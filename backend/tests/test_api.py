import io
import json


def test_health_endpoint(unauth_client):
    res = unauth_client.get("/api/health")
    assert res.status_code == 200
    data = res.json()
    assert data["status"] == "ok"
    assert data["service"] == "luffy-ai-backend"


def test_protected_routes_require_token(unauth_client):
    res = unauth_client.get("/api/conversations")
    assert res.status_code == 401
    res_settings = unauth_client.get("/api/settings/profile")
    assert res_settings.status_code == 401
    res_analytics = unauth_client.get("/api/analytics/overview")
    assert res_analytics.status_code == 401


def test_auth_sync_and_profile_settings(client_factory):
    client = client_factory(uid="uid-101", email="captain@luffy.ai", name="Captain")
    res = client.post("/api/auth/sync")
    assert res.status_code == 200
    profile = res.json()
    assert profile["firebase_uid"] == "uid-101"
    assert profile["email"] == "captain@luffy.ai"
    assert profile["display_name"] == "Captain"

    # Update profile
    upd = client.patch("/api/settings/profile", json={"display_name": "Monkey D. Luffy", "bio": "Pirate King"})
    assert upd.status_code == 200
    assert upd.json()["display_name"] == "Monkey D. Luffy"
    assert upd.json()["bio"] == "Pirate King"

    # Get & update preferences
    prefs = client.get("/api/settings/preferences")
    assert prefs.status_code == 200
    assert prefs.json()["theme"] == "obsidian-gold"

    upd_prefs = client.patch(
        "/api/settings/preferences",
        json={
            "theme": "midnight-charcoal",
            "language": "Japanese",
            "notifications": {"task_alerts": False, "weekly_digest": True, "new_tools": True},
        },
    )
    assert upd_prefs.status_code == 200
    assert upd_prefs.json()["theme"] == "midnight-charcoal"
    assert upd_prefs.json()["language"] == "Japanese"
    assert upd_prefs.json()["notifications"]["task_alerts"] is False


def test_conversation_crud_and_user_isolation(client_factory):
    alice = client_factory(uid="uid-alice", email="alice@luffy.ai", name="Alice")
    bob = client_factory(uid="uid-bob", email="bob@luffy.ai", name="Bob")

    alice.post("/api/auth/sync")
    bob.post("/api/auth/sync")

    created = alice.post("/api/conversations", json={"title": "Stripe Webhooks", "topic": "System Design"})
    assert created.status_code == 201
    conv_id = created.json()["id"]

    # Bob cannot read, modify, or delete Alice's conversation
    assert bob.get(f"/api/conversations/{conv_id}").status_code == 404
    assert bob.patch(f"/api/conversations/{conv_id}", json={"title": "Hacked"}).status_code == 404
    assert bob.delete(f"/api/conversations/{conv_id}").status_code == 404

    # Alice can rename, pin, favourite, and search
    patched = alice.patch(
        f"/api/conversations/{conv_id}",
        json={"title": "SaaS Billing Architecture", "is_pinned": True, "is_favourite": True},
    )
    assert patched.status_code == 200
    assert patched.json()["is_pinned"] is True
    assert patched.json()["is_favourite"] is True

    searched = alice.get("/api/conversations", params={"q": "Billing", "pinned": True})
    assert searched.status_code == 200
    assert len(searched.json()) == 1

    # Delete
    deleted = alice.delete(f"/api/conversations/{conv_id}")
    assert deleted.status_code == 204
    assert alice.get(f"/api/conversations/{conv_id}").status_code == 404


def test_multi_turn_chat_streaming_feedback_and_regenerate(client_factory, mock_gemini):
    client = client_factory(uid="uid-chat", email="chat@luffy.ai", name="Tester")
    client.post("/api/auth/sync")

    conv_res = client.post("/api/conversations", json={"title": "New Conversation"})
    conv_id = conv_res.json()["id"]

    # Turn 1 (non-stream)
    msg1 = client.post(f"/api/chat/{conv_id}/message", json={"content": "Explain Python async generators"})
    assert msg1.status_code == 200
    data1 = msg1.json()
    assert data1["user_message"]["role"] == "user"
    assert data1["assistant_message"]["role"] == "assistant"
    ai_msg_id = data1["assistant_message"]["id"]

    # Feedback toggle
    fb = client.patch(f"/api/chat/messages/{ai_msg_id}/feedback", json={"feedback": "like"})
    assert fb.status_code == 200
    assert fb.json()["feedback"] == "like"

    # Turn 2 (SSE streaming with file attachment)
    file_bytes = io.BytesIO(b"col1,col2\n10,20\n30,40\n")
    stream_res = client.post(
        f"/api/chat/{conv_id}/stream",
        data={"content": "Analyze this CSV data", "tool_id": "data-analyst"},
        files={"files": ("metrics.csv", file_bytes, "text/csv")},
    )
    assert stream_res.status_code == 200
    assert "text/event-stream" in stream_res.headers["content-type"]
    events = [
        json.loads(line.replace("data: ", ""))
        for line in stream_res.text.splitlines()
        if line.startswith("data: ")
    ]
    event_types = [e["type"] for e in events]
    assert "user_message" in event_types
    assert "chunk" in event_types
    assert "done" in event_types

    # Verify history context was passed
    assert len(mock_gemini.calls[-1]["history"]) == 2
    assert len(mock_gemini.calls[-1]["attachments"]) == 1

    # Regenerate last response
    regen = client.post(f"/api/chat/{conv_id}/regenerate")
    assert regen.status_code == 200
    assert "Luffy AI" in regen.json()["content"]

    # Verify messages stored in MongoDB
    msgs = client.get(f"/api/chat/../conversations/{conv_id}/messages")
    # Also test canonical route
    msgs = client.get(f"/api/conversations/{conv_id}/messages")
    assert msgs.status_code == 200
    assert len(msgs.json()) == 4


def test_ai_tools_and_analytics(client_factory):
    client = client_factory(uid="uid-tools", email="tools@luffy.ai", name="Builder")
    client.post("/api/auth/sync")

    tools_res = client.get("/api/tools")
    assert tools_res.status_code == 200
    assert len(tools_res.json()["tools"]) == 10

    fav_res = client.put("/api/tools/code-generator/favourite", json={"is_favourite": True})
    assert fav_res.status_code == 200
    assert fav_res.json()["is_favourite"] is True

    run_res = client.post(
        "/api/tools/translator/run",
        data={
            "prompt": "Hello world",
            "options_json": json.dumps({"target_language": "Japanese"}),
            "save_to_history": "true",
        },
    )
    assert run_res.status_code == 200
    body = run_res.json()
    assert body["tool_id"] == "translator"
    assert body["conversation_id"] is not None

    # Image generator honest fallback when Imagen is unavailable
    img_res = client.post(
        "/api/tools/image-generator/run",
        data={"prompt": "Golden futuristic AI pavilion", "save_to_history": "false"},
    )
    assert img_res.status_code == 200
    assert img_res.json()["image_generated"] is False
    assert img_res.json()["image_error"] is not None

    # Real MongoDB analytics check
    analytics = client.get("/api/analytics/overview")
    assert analytics.status_code == 200
    ov = analytics.json()
    assert ov["kpis"]["total_conversations"] == 1
    assert ov["kpis"]["total_messages"] >= 2
    assert len(ov["daily_usage"]) == 7
    assert len(ov["monthly_activity"]) == 6
    assert len(ov["frequently_used_tools"]) >= 1


def test_file_parser_and_topic_classifier():
    from app.services.file_parser import extract_file_content
    from app.services.gemini_service import classify_topic

    csv_text, is_img = extract_file_content("sales.csv", "text/csv", b"day,rev\nMon,100\nTue,200\n")
    assert is_img is False
    assert "CSV File (3 rows)" in csv_text
    assert "Mon,100" in csv_text

    _, img_flag = extract_file_content("photo.png", "image/png", b"\x89PNG")
    assert img_flag is True

    assert classify_topic("How do Redis cache and API webhooks scale?") == "System Design"
    assert classify_topic("Any prompt", tool_id="math-assistant") == "Study & Math"


def test_voice_ai_assistant_transcript_and_audio(client_factory, mock_gemini):
    client = client_factory(uid="uid-voice", email="voice@luffy.ai", name="VoiceTester")
    client.post("/api/auth/sync")

    # 1. Transcript turn
    res1 = client.post(
        "/api/voice/respond",
        data={
            "transcript": "Explain quantum computing briefly",
            "language": "English (US)",
            "response_style": "concise",
        },
    )
    assert res1.status_code == 200
    d1 = res1.json()
    assert d1["conversation_id"]
    assert d1["user_message"]["content"] == "Explain quantum computing briefly"
    assert d1["speech_text"]
    conv_id = d1["conversation_id"]

    # 2. Follow-up audio clip turn in the same conversation
    audio_file = io.BytesIO(b"RIFF\x00\x00\x00\x00WAVEfmt ")
    res2 = client.post(
        "/api/voice/respond",
        data={"conversation_id": conv_id, "transcript": ""},
        files={"audio": ("clip.webm", audio_file, "audio/webm")},
    )
    assert res2.status_code == 200
    d2 = res2.json()
    assert d2["conversation_id"] == conv_id
    assert len(mock_gemini.calls[-1]["history"]) == 2
    assert mock_gemini.calls[-1]["attachments"][0]["mime_type"] == "audio/webm"


def test_collaborators_workspaces_rbac_shared_chat_and_grammar(client_factory, mock_gemini):
    alice = client_factory(uid="uid-ws-alice", email="alice@luffy.ai", name="Alice Admin")
    bob = client_factory(uid="uid-ws-bob", email="bob@luffy.ai", name="Bob Member")
    charlie = client_factory(uid="uid-ws-charlie", email="charlie@luffy.ai", name="Charlie Outsider")

    alice.post("/api/auth/sync")
    bob.post("/api/auth/sync")
    charlie.post("/api/auth/sync")

    # 1. Alice creates a workspace (becomes admin)
    ws_res = alice.post(
        "/api/workspaces",
        json={"name": "AI Study Squad", "description": "Collaborative ML & Grammar prep", "mode": "general"},
    )
    assert ws_res.status_code == 201
    ws = ws_res.json()
    ws_id = ws["id"]
    assert ws["role"] == "admin"
    assert ws["member_count"] == 1

    # 2. Outsider cannot access members or messages
    assert charlie.get(f"/api/workspaces/{ws_id}/members").status_code == 403
    assert charlie.get(f"/api/workspaces/{ws_id}/messages").status_code == 403

    # 3. Unregistered email invite fails cleanly
    missing_inv = alice.post(f"/api/workspaces/{ws_id}/invite", json={"email": "nobody@unknown.com"})
    assert missing_inv.status_code == 404

    # 4. Alice invites Bob and Charlie
    inv_bob = alice.post(f"/api/workspaces/{ws_id}/invite", json={"email": "bob@luffy.ai"})
    assert inv_bob.status_code == 201
    inv_charlie = alice.post(f"/api/workspaces/{ws_id}/invite", json={"email": "charlie@luffy.ai"})
    assert inv_charlie.status_code == 201

    # 5. Bob sees pending invite and accepts; Charlie rejects
    bob_invs = bob.get("/api/invitations").json()
    assert len(bob_invs) == 1
    acc = bob.post(f"/api/invitations/{bob_invs[0]['id']}/accept")
    assert acc.status_code == 200
    assert acc.json()["status"] == "accepted"

    rej = charlie.post(f"/api/invitations/{inv_charlie.json()['id']}/reject")
    assert rej.status_code == 200
    assert rej.json()["status"] == "rejected"

    # 6. Members list shows Alice (admin) and Bob (member)
    members = bob.get(f"/api/workspaces/{ws_id}/members").json()
    roles_by_uid = {m["user_id"]: m["role"] for m in members}
    assert roles_by_uid == {"uid-ws-alice": "admin", "uid-ws-bob": "member"}

    # 7. Bob (member) cannot invite or remove members (admin-only RBAC)
    assert bob.post(f"/api/workspaces/{ws_id}/invite", json={"email": "charlie@luffy.ai"}).status_code == 403
    assert bob.delete(f"/api/workspaces/{ws_id}/members/uid-ws-alice").status_code == 403

    # 8. Shared Chat & Shared Grammar Practice visible to all members + Activity History
    msg_res = bob.post(
        f"/api/workspaces/{ws_id}/messages",
        json={"content": "She don't likes coffee yesterday.", "mode": "grammar"},
    )
    assert msg_res.status_code == 201
    assert mock_gemini.calls[-1]["tool_id"] == "grammar-practice"

    shared_msgs = alice.get(f"/api/workspaces/{ws_id}/messages").json()
    assert len(shared_msgs) == 2
    assert shared_msgs[0]["sender_name"] == "Bob Member"
    assert shared_msgs[0]["sender_role"] == "member"
    assert shared_msgs[1]["role"] == "assistant"

    activity = alice.get(f"/api/workspaces/{ws_id}/activity").json()
    assert len(activity) >= 4

    # 9. Admin removes Bob
    rem = alice.delete(f"/api/workspaces/{ws_id}/members/uid-ws-bob")
    assert rem.status_code == 204
    assert bob.get(f"/api/workspaces/{ws_id}/messages").status_code == 403


def test_smart_prompt_improver_crud_and_regenerate(client_factory, mock_gemini):
    alice = client_factory(uid="uid-prompt-alice", email="alice@luffy.ai", name="Alice")
    bob = client_factory(uid="uid-prompt-bob", email="bob@luffy.ai", name="Bob")
    alice.post("/api/auth/sync")
    bob.post("/api/auth/sync")

    # 1. Improve simple prompt
    imp = alice.post(
        "/api/prompts/improve",
        json={"original_prompt": "Explain Machine Learning", "context": "for beginners", "tone": "beginner"},
    )
    assert imp.status_code == 201
    data = imp.json()
    prompt_id = data["id"]
    assert "Explain Machine Learning" in data["improved_prompt"]
    assert len(data["suggestions"]) == 3
    assert data["context_summary"]

    # 2. History isolated per user
    assert len(alice.get("/api/prompts/history").json()) == 1
    assert len(bob.get("/api/prompts/history").json()) == 0

    # 3. Manual edit saved to MongoDB
    edited = alice.put(
        f"/api/prompts/{prompt_id}",
        json={"improved_prompt": "Custom edited ML prompt for viva.", "selected_index": 0},
    )
    assert edited.status_code == 200
    assert edited.json()["improved_prompt"] == "Custom edited ML prompt for viva."

    # 4. Regenerate variations
    regen = alice.post(
        "/api/prompts/regenerate",
        json={"prompt_id": prompt_id, "original_prompt": "Explain Machine Learning", "context": "viva", "tone": "detailed"},
    )
    assert regen.status_code == 200
    assert "Fresh variation:" in regen.json()["improved_prompt"]

    # 5. Bob cannot edit or delete Alice's prompt; Alice can delete
    assert bob.delete(f"/api/prompts/{prompt_id}").status_code == 404
    assert alice.delete(f"/api/prompts/{prompt_id}").status_code == 204
    assert len(alice.get("/api/prompts/history").json()) == 0


