/**
 * AppMediator — Central Mediator Pattern implementation for MindCare Pro.
 *
 * Coordinates cross-domain interactions between application colleagues
 * (Clients, Consultants, CarePlans, Appointments, Notifications, VaultFiles, Auth/Session)
 * so views and handlers do not directly couple or duplicate cross-cutting state updates.
 */

import { uid, getNowDateString } from '../utils/formatters.js';
import {
  deduplicateAppointments,
  normalizeDate,
  normalizeTime
} from './supabaseClient.js';

export const MEDIATOR_EVENTS = {
  CARE_PLAN_ASSIGNED: 'CARE_PLAN_ASSIGNED',
  CARE_PLAN_TOGGLED: 'CARE_PLAN_TOGGLED',
  APPOINTMENT_STATUS_CHANGED: 'APPOINTMENT_STATUS_CHANGED',
  ADMIN_CLIENT_REMOVED: 'ADMIN_CLIENT_REMOVED',
  ADMIN_CONSULTANT_REMOVED: 'ADMIN_CONSULTANT_REMOVED'
};

export class AppMediator {
  constructor() {
    this.colleagues = new Map();
    this.listeners = new Map();
    this.eventLog = [];
  }

  /**
   * Register a named colleague (domain module or handler) with the mediator.
   */
  registerColleague(name, colleague) {
    if (!name) return;
    this.colleagues.set(name, colleague);
  }

  unregisterColleague(name) {
    this.colleagues.delete(name);
  }

  getColleague(name) {
    return this.colleagues.get(name) || null;
  }

  /**
   * Subscribe to mediated domain events (supports '*' wildcard).
   * Returns an unsubscribe function.
   */
  subscribe(event, listener) {
    if (typeof listener !== 'function') return () => {};
    if (!this.listeners.has(event)) {
      this.listeners.set(event, new Set());
    }
    this.listeners.get(event).add(listener);
    return () => {
      this.listeners.get(event)?.delete(listener);
    };
  }

  emit(event, payload) {
    this.eventLog.unshift({
      event,
      payload,
      timestamp: new Date().toISOString()
    });
    if (this.eventLog.length > 50) {
      this.eventLog.length = 50;
    }

    const specific = this.listeners.get(event);
    if (specific) {
      specific.forEach((fn) => {
        try {
          fn(payload, event);
        } catch (err) {
          console.warn(`Mediator listener error (${event}):`, err);
        }
      });
    }

    const wildcard = this.listeners.get('*');
    if (wildcard) {
      wildcard.forEach((fn) => {
        try {
          fn(payload, event);
        } catch (err) {
          console.warn(`Mediator wildcard listener error (${event}):`, err);
        }
      });
    }
  }

  /**
   * Central mediation entry point: coordinates state updates across multiple colleagues
   * in response to an event from `sender`.
   */
  notify(sender, event, payload, state) {
    const dateStr = payload?.dateStr || getNowDateString();
    let nextState = state;

    switch (event) {
      case MEDIATOR_EVENTS.CARE_PLAN_ASSIGNED: {
        const { plan, client } = payload || {};
        if (!plan || !client) break;
        const clientUid = plan.uid || client.uid || (client.person_id ? 'u' + client.person_id : 'u' + client.id);
        const notifs = [
          {
            id: uid(),
            to: clientUid,
            msg: `New care plan action step assigned: ${plan.title}`,
            date: dateStr,
            read: false
          }
        ];
        if (client.id && String(client.id) !== String(clientUid)) {
          notifs.push({
            id: uid(),
            to: String(client.id),
            msg: `New care plan action step assigned: ${plan.title}`,
            date: dateStr,
            read: false
          });
        }
        nextState = {
          ...state,
          pl: [plan, ...(state.pl || [])],
          nf: [...notifs, ...(state.nf || [])]
        };
        break;
      }

      case MEDIATOR_EVENTS.CARE_PLAN_TOGGLED: {
        const { id, actorName } = payload || {};
        const target = (state.pl || []).find((x) => x.id === id);
        if (!target) break;
        const nextDone = !target.done;
        nextState = {
          ...state,
          pl: (state.pl || []).map((x) => (x.id === id ? { ...x, done: nextDone } : x)),
          nf: [
            {
              id: uid(),
              to: target.consultant_id || 'cons',
              msg: `${actorName || 'Client'}${nextDone ? ' completed action step: ' : ' reopened: '}${target.title}`,
              date: dateStr,
              read: false
            },
            ...(state.nf || [])
          ]
        };
        break;
      }

      case MEDIATOR_EVENTS.APPOINTMENT_STATUS_CHANGED: {
        const { id, appointment, status, actorRole } = payload || {};
        if (!appointment || !status) break;
        const updatedAp = (state.ap || []).map((x) => {
          const isMatch =
            x.id === id ||
            (normalizeDate(x.date) === normalizeDate(appointment.date) &&
              normalizeTime(x.time) === normalizeTime(appointment.time) &&
              String(x.consultant_id || '').replace(/^u/i, '') ===
                String(appointment.consultant_id || '').replace(/^u/i, '') &&
              String(x.cid || x.uid || '').replace(/^u/i, '') ===
                String(appointment.cid || appointment.uid || '').replace(/^u/i, ''));
          return isMatch ? { ...x, status } : x;
        });

        const notifTo =
          status === 'CANCELLED' && actorRole === 'client'
            ? appointment.consultant_id || 'cons'
            : appointment.uid;
        const notifMsg =
          status === 'CONFIRMED'
            ? `Your session on ${appointment.date} at ${appointment.time} is now confirmed.`
            : `Session on ${appointment.date} at ${appointment.time} was cancelled.`;

        nextState = {
          ...state,
          ap: deduplicateAppointments(updatedAp),
          nf: [
            { id: uid(), to: notifTo, msg: notifMsg, date: dateStr, read: false },
            ...(state.nf || [])
          ]
        };
        break;
      }

      case MEDIATOR_EVENTS.ADMIN_CLIENT_REMOVED: {
        const { client, removedAccounts, isRemovedFn } = payload || {};
        if (!client) break;
        const clientId = client.id;
        const clientUid = client.uid;
        const clientEmail = (client.email || '').trim().toLowerCase();
        const checkRemoved = isRemovedFn || (() => false);

        nextState = {
          ...state,
          removedAccounts: removedAccounts || state.removedAccounts || [],
          cl: (state.cl || []).filter(
            (c) =>
              !checkRemoved(c, removedAccounts) &&
              String(c.id) !== String(clientId) &&
              String(c.uid) !== String(clientUid) &&
              (c.email || '').trim().toLowerCase() !== clientEmail
          ),
          acc: (state.acc || []).filter(
            (a) =>
              !checkRemoved(a, removedAccounts) &&
              String(a.id) !== String(clientUid) &&
              String(a.client_id) !== String(clientId) &&
              (a.email || '').trim().toLowerCase() !== clientEmail
          ),
          pl: (state.pl || []).filter(
            (p) =>
              String(p.cid) !== String(clientId) &&
              String(p.client_id) !== String(clientId) &&
              String(p.uid) !== String(clientUid) &&
              (p.client_email || '').trim().toLowerCase() !== clientEmail
          ),
          ap: (state.ap || []).filter(
            (a) => String(a.cid) !== String(clientId) && String(a.uid) !== String(clientUid)
          ),
          fl: (state.fl || []).filter(
            (f) => String(f.cid) !== String(clientId) && String(f.uid) !== String(clientUid)
          ),
          nf: (state.nf || []).filter(
            (n) => String(n.to) !== String(clientUid) && String(n.to) !== String(clientId)
          )
        };
        break;
      }

      case MEDIATOR_EVENTS.ADMIN_CONSULTANT_REMOVED: {
        const { consultant, removedAccounts, isRemovedFn } = payload || {};
        if (!consultant) break;
        const consId = consultant.id;
        const consUid = consultant.uid;
        const consEmail = (consultant.email || '').trim().toLowerCase();
        const checkRemoved = isRemovedFn || (() => false);

        nextState = {
          ...state,
          removedAccounts: removedAccounts || state.removedAccounts || [],
          consultants: (state.consultants || []).filter(
            (c) =>
              !checkRemoved(c, removedAccounts) &&
              String(c.id) !== String(consId) &&
              String(c.uid) !== String(consUid) &&
              (c.email || '').trim().toLowerCase() !== consEmail
          ),
          acc: (state.acc || []).filter(
            (a) =>
              !checkRemoved(a, removedAccounts) &&
              String(a.id) !== String(consUid) &&
              String(a.consultant_id) !== String(consId) &&
              (a.email || '').trim().toLowerCase() !== consEmail
          ),
          cl: (state.cl || []).map((c) =>
            String(c.assignedConsultantId) === String(consId) ||
            String(c.assignedConsultantId) === String(consUid) ||
            String(c.consultant_id) === String(consId)
              ? { ...c, assignedConsultantId: null, consultant_id: null }
              : c
          )
        };
        break;
      }

      default:
        break;
    }

    this.emit(event, { sender, payload });
    return nextState;
  }
}

export const appMediator = new AppMediator();
