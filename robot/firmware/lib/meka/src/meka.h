// Lógica de los robots MEKA. Sin Arduino: se compila y se prueba igual en el PC (test/).
// Con -DMEKA_MECHA es el mecha; sin él, MEKA Bot.
#pragma once
#include "meka/audio.h"
#include "meka/brain.h"
#include "meka/client.h"
#include "meka/emotion.h"
#include "meka/events.h"
#include "meka/face.h"
#include "meka/motion.h"
#include "meka/test_mode.h"
#include "meka/touch.h"
#include "meka/upright.h"
#ifdef MEKA_MECHA
#include "meka/mecha/gestures.h"
#include "meka/mecha/link.h"
#include "meka/mecha/power.h"
#include "meka/mecha/safety.h"
#include "meka/mecha/straight.h"
#else
#include "meka/bot/gestures.h"
#include "meka/bot/safety.h"
#endif
