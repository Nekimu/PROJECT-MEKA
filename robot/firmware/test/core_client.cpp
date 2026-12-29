// El cliente del robot contra un MEKA Core de verdad: `core_client PUERTO TOKEN pregunta|di TEXTO`.
// Lo lanza tests/test_robot_firmware.py. Escribe lo que el robot habría hecho.
#include <arpa/inet.h>
#include <netinet/in.h>
#include <sys/socket.h>
#include <sys/time.h>
#include <unistd.h>

#include <cstdio>

#include "meka.h"

using namespace meka;

struct Socket : Stream {
  int fd;
  explicit Socket(int f) : fd(f) {}
  ~Socket() override { ::close(fd); }
  bool write(const uint8_t* p, size_t n) override {
    while (n) {
      const ssize_t sent = ::send(fd, p, n, MSG_NOSIGNAL);
      if (sent <= 0) return false;
      p += sent;
      n -= sent;
    }
    return true;
  }
  int read(uint8_t* p, size_t n) override { return static_cast<int>(::recv(fd, p, n, 0)); }
};

static std::unique_ptr<Stream> dial(const Endpoint& e) {
  const int fd = ::socket(AF_INET, SOCK_STREAM, 0);
  const timeval limit{20, 0};
  ::setsockopt(fd, SOL_SOCKET, SO_RCVTIMEO, &limit, sizeof limit);
  sockaddr_in to{};
  to.sin_family = AF_INET;
  to.sin_port = htons(e.port);
  ::inet_pton(AF_INET, e.host.c_str(), &to.sin_addr);
  if (::connect(fd, reinterpret_cast<sockaddr*>(&to), sizeof to)) {
    ::close(fd);
    return nullptr;
  }
  return std::make_unique<Socket>(fd);
}

static void play(Client& client, const std::string& id) {
  size_t samples = 0;
  const bool ok = client.play(id, [&](const int16_t*, size_t n) { samples += n; return true; });
  std::printf("audio ok=%d muestras=%zu estado=%d\n", ok, samples, client.status());
}

int main(int argc, char** argv) {
  if (argc < 4) return 2;
  Endpoint core;
  core.port = static_cast<uint16_t>(std::atoi(argv[1]));
  core.token = argv[2];
  Client client(core, dial);
  if (!std::strcmp(argv[3], "pregunta")) {
    std::vector<int16_t> pcm(kSampleRate);
    for (size_t i = 0; i < pcm.size(); ++i) pcm[i] = static_cast<int16_t>(8000 * std::sin(i * 0.17));
    std::vector<Reply> replies;
    const bool ok = client.ask(pcm.data(), pcm.size(), replies);
    std::printf("respuesta ok=%d estado=%d\n", ok, client.status());
    for (const Reply& r : replies) {
      std::printf("dice %s\n", r.text.c_str());
      play(client, r.audio);
    }
    return 0;
  }
  const std::string id = client.speech(argc > 4 ? argv[4] : "");
  std::printf("voz id=%d estado=%d\n", !id.empty(), client.status());
  if (!id.empty()) play(client, id);
}
