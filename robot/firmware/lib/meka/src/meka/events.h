// JSON de MEKA Core → estructuras del robot. Los campos y eventos desconocidos se ignoran.
#pragma once
#include <ArduinoJson.h>

#include <string>
#include <vector>

#include "emotion.h"

namespace meka {

struct Event {
  enum Type : uint8_t {
    None, Emotion, Message, Working, Done, Failed, Confirm, Confirmed, Reminder, Nudge, Radar, BudgetLow,
    FocusOn, FocusOff
  } type = None;
  Look look = Look::Idle;
  std::string text;
};

inline Event parse_event(const char* json, size_t length) {
  JsonDocument doc;
  Event e;
  if (deserializeJson(doc, json, length)) return e;
  const char* type = doc["type"] | "";
  JsonObjectConst data = doc["data"];
  struct Row { const char* name; Event::Type type; Look look; };
  static const Row rows[] = {
      {"emotion", Event::Emotion, Look::Idle},          {"message", Event::Message, Look::Happy},
      {"agent.working", Event::Working, Look::Working}, {"agent.done", Event::Done, Look::Celebrate},
      {"agent.error", Event::Failed, Look::Error},      {"agent.confirm", Event::Confirm, Look::Thinking},
      {"agent.confirmed", Event::Confirmed, Look::Idle}, {"reminder.due", Event::Reminder, Look::Happy},
      {"nudge", Event::Nudge, Look::Happy},             {"radar.alert", Event::Radar, Look::Happy},
      {"budget.low", Event::BudgetLow, Look::Sad},      {"focus.started", Event::FocusOn, Look::Working},
      {"focus.ended", Event::FocusOff, Look::Happy}};
  for (const Row& row : rows)
    if (!std::strcmp(type, row.name)) {
      e.type = row.type;
      e.look = look_from(data["emotion"] | "", row.look);
      e.text = data["text"] | "";
    }
  if (e.type == Event::Reminder && (data["private"] | false)) e = {};  // El Core ya lo filtra
  return e;
}

struct Reply {
  std::string text, audio;  // audio vacío: esa frase no tiene voz
};

inline bool parse_replies(const std::string& body, std::vector<Reply>& out) {
  JsonDocument doc;
  if (deserializeJson(doc, body)) return false;
  if (!doc["replies"].is<JsonArrayConst>()) return false;
  for (JsonObjectConst r : doc["replies"].as<JsonArrayConst>()) out.push_back({r["text"] | "", r["audio"] | ""});
  return true;
}

inline std::string parse_audio_id(const std::string& body) {
  JsonDocument doc;
  if (deserializeJson(doc, body)) return "";
  return doc["audio"] | "";
}

inline std::string speech_body(const std::string& text) {
  JsonDocument doc;
  doc["text"] = text;
  std::string out;
  serializeJson(doc, out);
  return out;
}

}  // namespace meka
