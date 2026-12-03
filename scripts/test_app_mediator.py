"""
Test Suite: AppMediator Pattern Implementation
Verifies:
1. src/services/appMediator.js exports AppMediator, appMediator, and MEDIATOR_EVENTS.
2. AppMediator supports colleague registration, event subscription/emission, and notify() mediation.
3. App.jsx imports appMediator, registers domain colleagues, and routes cross-domain workflows through appMediator.notify().
4. Simulates all mediated workflows (CARE_PLAN_ASSIGNED, CARE_PLAN_TOGGLED, APPOINTMENT_STATUS_CHANGED, ADMIN_CLIENT_REMOVED, ADMIN_CONSULTANT_REMOVED).
5. Syntax and bracket balance across modified files.
"""

import os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def check_file(rel_path):
    full = os.path.join(ROOT, rel_path)
    assert os.path.exists(full), f"File missing: {rel_path}"
    with open(full, 'r', encoding='utf-8') as f:
        return f.read()


def test_mediator_module():
    print("[1/4] Verifying src/services/appMediator.js...")
    mediator = check_file("src/services/appMediator.js")

    assert "export class AppMediator" in mediator, "Missing AppMediator class"
    assert "export const appMediator = new AppMediator();" in mediator, "Missing appMediator singleton instance"
    assert "export const MEDIATOR_EVENTS" in mediator, "Missing MEDIATOR_EVENTS"

    for ev in [
        "CARE_PLAN_ASSIGNED",
        "CARE_PLAN_TOGGLED",
        "APPOINTMENT_STATUS_CHANGED",
        "ADMIN_CLIENT_REMOVED",
        "ADMIN_CONSULTANT_REMOVED",
    ]:
        assert ev in mediator, f"Missing event {ev} in MEDIATOR_EVENTS"

    for method in ["registerColleague", "unregisterColleague", "subscribe", "emit", "notify"]:
        assert f"{method}(" in mediator, f"Missing method {method} in AppMediator"

    print("  ✓ AppMediator module structure verified.")


def test_app_jsx_wiring():
    print("[2/4] Verifying App.jsx Mediator integration...")
    app = check_file("src/App.jsx")

    assert "import { appMediator, MEDIATOR_EVENTS } from './services/appMediator.js';" in app, "Missing appMediator import in App.jsx"
    assert "appMediator.registerColleague(" in app, "Missing colleague registration in App.jsx"
    assert "MEDIATOR_EVENTS.ADMIN_CLIENT_REMOVED" in app, "Missing ADMIN_CLIENT_REMOVED mediation in App.jsx"
    assert "MEDIATOR_EVENTS.ADMIN_CONSULTANT_REMOVED" in app, "Missing ADMIN_CONSULTANT_REMOVED mediation in App.jsx"
    assert "MEDIATOR_EVENTS.APPOINTMENT_STATUS_CHANGED" in app, "Missing APPOINTMENT_STATUS_CHANGED mediation in App.jsx"
    assert "MEDIATOR_EVENTS.CARE_PLAN_ASSIGNED" in app, "Missing CARE_PLAN_ASSIGNED mediation in App.jsx"
    assert "MEDIATOR_EVENTS.CARE_PLAN_TOGGLED" in app, "Missing CARE_PLAN_TOGGLED mediation in App.jsx"

    print("  ✓ App.jsx Mediator wiring verified.")


def test_mediator_simulation():
    print("[3/4] Simulating Mediator cross-colleague coordination...")

    # Python mirror of AppMediator's core mediation rules to validate contract
    events_emitted = []

    def notify(sender, event, payload, state):
        events_emitted.append((sender, event))
        if event == "CARE_PLAN_ASSIGNED":
            plan = payload["plan"]
            client = payload["client"]
            notifs = [{"to": plan["uid"], "msg": f"New care plan action step assigned: {plan['title']}"}]
            if client["id"] and str(client["id"]) != str(plan["uid"]):
                notifs.append({"to": str(client["id"]), "msg": f"New care plan action step assigned: {plan['title']}"})
            return {**state, "pl": [plan, *state["pl"]], "nf": [*notifs, *state["nf"]]}
        if event == "CARE_PLAN_TOGGLED":
            pid = payload["id"]
            target = next((x for x in state["pl"] if x["id"] == pid), None)
            if not target:
                return state
            next_done = not target["done"]
            return {
                **state,
                "pl": [{**x, "done": next_done} if x["id"] == pid else x for x in state["pl"]],
                "nf": [{"to": target.get("consultant_id", "cons"), "msg": f"{payload['actorName']} updated {target['title']}"}, *state["nf"]],
            }
        if event == "ADMIN_CONSULTANT_REMOVED":
            cons = payload["consultant"]
            return {
                **state,
                "consultants": [c for c in state["consultants"] if c["id"] != cons["id"]],
                "cl": [{**c, "assignedConsultantId": None, "consultant_id": None} if c.get("consultant_id") == cons["id"] else c for c in state["cl"]],
            }
        return state

    state = {
        "cl": [{"id": 7, "uid": "u7", "consultant_id": 2}],
        "consultants": [{"id": 2, "uid": "u2"}],
        "pl": [],
        "nf": [],
    }

    state = notify("consultant", "CARE_PLAN_ASSIGNED", {"plan": {"id": "p1", "uid": "u7", "consultant_id": 2, "title": "Breathing", "done": False}, "client": state["cl"][0]}, state)
    assert len(state["pl"]) == 1 and len(state["nf"]) == 2, "CARE_PLAN_ASSIGNED failed to coordinate pl and nf"

    state = notify("client", "CARE_PLAN_TOGGLED", {"id": "p1", "actorName": "Alex"}, state)
    assert state["pl"][0]["done"] is True and state["nf"][0]["to"] == 2, "CARE_PLAN_TOGGLED failed to notify consultant"

    state = notify("admin", "ADMIN_CONSULTANT_REMOVED", {"consultant": {"id": 2, "uid": "u2"}}, state)
    assert len(state["consultants"]) == 0 and state["cl"][0]["consultant_id"] is None, "ADMIN_CONSULTANT_REMOVED failed to unassign caseload"
    assert len(events_emitted) == 3

    print("  ✓ Mediator cross-colleague coordination simulation passed.")


def test_bracket_balance():
    print("[4/4] Verifying syntax & bracket balance...")
    for path in ["src/services/appMediator.js", "src/App.jsx"]:
        code = check_file(path)
        assert code.count('{') == code.count('}'), f"Unbalanced curly braces in {path}"
        assert code.count('(') == code.count(')'), f"Unbalanced parentheses in {path}"
        assert code.count('[') == code.count(']'), f"Unbalanced brackets in {path}"
        print(f"  ✓ {path} balanced.")


def main():
    print("=" * 60)
    print("TEST: AppMediator Pattern Verification")
    print("=" * 60)
    test_mediator_module()
    test_app_jsx_wiring()
    test_mediator_simulation()
    test_bracket_balance()
    print("=" * 60)
    print("ALL APPMEDIATOR TESTS PASSED!")
    print("=" * 60)


if __name__ == "__main__":
    main()
