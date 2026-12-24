// El cerebro del robot: qué cara poner, cuándo escuchar y qué decir. Sin hardware ni red.
#pragma once
#include <cstdint>
#include <deque>
#include <string>

#include "events.h"

namespace meka {

enum class Voice : uint8_t { Idle, Listening, Thinking, Speaking, Failed };

struct Command {
  enum Type : uint8_t {
    None,
    Listen,     // Graba hasta el silencio y pregunta a MEKA
    EndListen,  // Deja de grabar ya y envía lo que haya
    Hush,       // Calla
    Say,        // Sintetiza y reproduce `text`
    Gesture     // Haz el gesto de `look`
  } type = None;
  std::string text;
  Look look = Look::Idle;
};

class Brain {
 public:
  uint32_t sleep_after_ms = 10 * 60 * 1000;
  uint32_t say_expires_ms = 2 * 60 * 1000;

  void on_touch(uint32_t now) {
    active_ = now;
    if (mood_ == Look::Sleeping) feel(Look::Idle, now, 0);  // La despiertas
    if (voice_ == Voice::Speaking) return push({Command::Hush, "", {}});
    if (voice_ == Voice::Listening) return push({Command::EndListen, "", {}});
    if (voice_ == Voice::Thinking || waiting_) return;
    if (!online_) return feel(Look::Error, now, 2500);
    waiting_ = true;
    push({Command::Listen, "", {}});
  }

  void on_link(bool online, uint32_t now) {
    if (online == online_) return;
    online_ = online;
    active_ = now;
    if (online) feel(Look::Happy, now, 3000);
    else confirm_ = false;
  }

  void on_voice(Voice v, uint32_t now) {
    active_ = now;
    waiting_ = false;
    voice_ = v == Voice::Failed ? Voice::Idle : v;
    if (v == Voice::Failed) feel(Look::Error, now, 4000);
  }

  void on_event(const Event& e, uint32_t now) {
    if (e.type == Event::None) return;
    active_ = now;
    switch (e.type) {
      case Event::Working: feel(e.look, now, 10 * 60 * 1000); break;
      case Event::Confirm: confirm_ = true; feel(e.look, now, 60 * 1000); break;
      case Event::Confirmed: confirm_ = false; feel(e.look, now, 1); break;
      case Event::FocusOn: focus_ = true; feel(e.look, now, 3000); break;
      case Event::FocusOff: focus_ = false; feel(e.look, now, 5000); break;
      case Event::Reminder:
      case Event::Nudge:
        say(e.text, now);
        feel(e.look, now, 6000);
        break;
      case Event::Emotion:
        // «thinking» dura lo que tarde el núcleo; «sleeping» e «idle» no caducan
        feel(e.look, now, e.look == Look::Thinking ? 5 * 60 * 1000 : 8000);
        break;
      default: feel(e.look, now, 7000);
    }
  }

  void tick(uint32_t now) {
    if (timed_ && now - since_ >= for_) {
      timed_ = false;
      mood_ = Look::Idle;
      push({Command::Gesture, "", Look::Idle});
    }
    if (mood_ == Look::Idle && voice_ == Voice::Idle && now - active_ >= sleep_after_ms) {
      mood_ = Look::Sleeping;
      push({Command::Gesture, "", Look::Sleeping});
    }
    while (!pending_.empty() && now - pending_.front().at > say_expires_ms) pending_.pop_front();
    if (!pending_.empty() && voice_ == Voice::Idle && !waiting_ && online_) {
      waiting_ = true;
      push({Command::Say, pending_.front().text, {}});
      pending_.pop_front();
    }
  }

  Command next() {
    if (out_.empty()) return {};
    Command c = out_.front();
    out_.pop_front();
    return c;
  }

  Look look() const {
    if (voice_ == Voice::Listening) return Look::Listening;
    if (voice_ == Voice::Thinking) return Look::Thinking;
    if (!online_) return Look::Offline;
    return mood_;
  }
  Voice voice() const { return voice_; }
  bool asking_permission() const { return confirm_; }  // La luz del pecho parpadea en ámbar
  // Al escuchar, los servos quietos: su zumbido entra por el micrófono, que está en la cabeza.
  // Al hablar, las ruedas quietas: altavoces y motores juntos se comen la batería.
  bool may_gesture() const { return voice_ != Voice::Listening && !focus_; }
  bool may_drive() const { return voice_ == Voice::Idle && !focus_ && !confirm_; }

 private:
  struct Pending { std::string text; uint32_t at; };

  void feel(Look look, uint32_t now, uint32_t ms) {
    const bool changed = look != mood_;
    mood_ = look;
    since_ = now;
    for_ = ms;
    timed_ = look != Look::Idle && look != Look::Sleeping;
    if (changed) push({Command::Gesture, "", look});
  }
  void say(const std::string& text, uint32_t now) {
    if (text.empty()) return;
    if (pending_.size() >= 3) pending_.pop_front();
    pending_.push_back({text, now});
  }
  void push(Command c) {
    if (out_.size() < 16) out_.push_back(std::move(c));
  }

  Look mood_ = Look::Idle;
  Voice voice_ = Voice::Idle;
  bool online_ = false, waiting_ = false, confirm_ = false, focus_ = false, timed_ = false;
  uint32_t since_ = 0, for_ = 0, active_ = 0;
  std::deque<Command> out_;
  std::deque<Pending> pending_;
};

}  // namespace meka
