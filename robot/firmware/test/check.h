// Lo justo para probar sin dependencias.
#pragma once
#include <cstdio>
inline int g_failed = 0, g_checks = 0;
#define CHECK(x) \
  do { \
    ++g_checks; \
    if (!(x)) { ++g_failed; std::printf("FALLA %s:%d  %s\n", __FILE__, __LINE__, #x); } \
  } while (0)
inline int report() {
  std::printf("%d comprobaciones, %d fallos\n", g_checks, g_failed);
  return g_failed ? 1 : 0;
}
