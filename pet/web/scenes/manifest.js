// Catálogo Paper-Doll v2.1 (escenarios compartidos, piezas por avatar y disfraces heredados).
// Todo lo que sigue a la asignación es JSON puro validado por tests/test_pet_skins.py.
window.MEKA_SCENES = {
  "version": "2.1",
  "scenes": {
    "desk_pc": {
      "label": "Escritorio MEKA",
      "bodyPose": "seated_desk",
      "recommendedHead": "focus_glasses",
      "bg": "scenes/desk_pc/bg.webp",
      "defaultFg": "laptop_code",
      "fgVariants": {
        "laptop_code": "scenes/desk_pc/fg_laptop_code.webp"
      },
      "seatAnchor": { "x": 160, "y": 230 },
      "fallbackStates": ["focus", "working"],
      "allowLegacyStageFallback": true,
      "legacyStageOffset": { "dx": 0, "dy": 22, "scale": 0.92 },
      "fx": { "kind": "screen_glow", "defaultColor": "#38bdf8", "particle": "bolt" }
    },
    "sofa_gaming": {
      "label": "Sofá Dinámico",
      "bodyPose": "seated_sofa_pad",
      "recommendedHead": "gaming_headset",
      "bg": "scenes/sofa_gaming/bg.webp",
      "defaultFg": "gamepad",
      "fgVariants": {
        "gamepad": "scenes/sofa_gaming/fg_gamepad.webp",
        "snack": "scenes/sofa_gaming/fg_snack.webp"
      },
      "seatAnchor": { "x": 160, "y": 240 },
      "fallbackStates": ["gaming", "happy"],
      "allowLegacyStageFallback": false,
      "fx": { "kind": "tv_glow", "defaultColor": "#818cf8", "particle": "gamepad" }
    },
    "music_lounge": {
      "label": "Rincón Musical",
      "bodyPose": "seated_desk",
      "recommendedHead": "gaming_headset",
      "bg": "scenes/music_lounge/bg.webp",
      "defaultFg": "music_deck",
      "fgVariants": {
        "music_deck": "scenes/music_lounge/fg_music_deck.webp"
      },
      "seatAnchor": { "x": 160, "y": 236 },
      "fallbackStates": ["dance"],
      "allowLegacyStageFallback": false,
      "fx": { "kind": "music_glow", "defaultColor": "#a855f7", "particle": "music" }
    },
    "cafe_break": {
      "label": "Pausa de Café",
      "bodyPose": "seated_desk",
      "recommendedHead": "default",
      "bg": "scenes/cafe_break/bg.webp",
      "defaultFg": "cafe_mug",
      "fgVariants": {
        "cafe_mug": "scenes/cafe_break/fg_cafe_mug.webp"
      },
      "seatAnchor": { "x": 160, "y": 236 },
      "fallbackStates": ["chill"],
      "allowLegacyStageFallback": false,
      "fx": { "kind": "cafe_warm", "defaultColor": "#f59e0b", "particle": "coffee" }
    },
    "bed_sleep": {
      "label": "Descanso en Cama",
      "bodyPose": "lying_bed",
      "recommendedHead": "sleep_cozy",
      "bg": "scenes/bed_sleep/bg.webp",
      "defaultFg": "blanket_sleep",
      "fgVariants": {
        "blanket_sleep": "scenes/bed_sleep/fg_blanket_sleep.webp"
      },
      "pillowAnchor": { "x": 160, "y": 155 },
      "fallbackStates": ["sleeping", "yawn"],
      "allowLegacyStageFallback": true,
      "legacyStageOffset": { "dx": 0, "dy": 14, "scale": 0.90 },
      "fx": { "kind": "night_lamp", "defaultColor": "#a78bfa", "particle": "sparkle" }
    }
  },
  "skinParts": {
    "kiriko": {
      "neckPivot": { "x": 160, "y": 178 },
      "hairBack": null,
      "bodies": {
        "standing": "skins/kiriko/bodies/standing.webp",
        "seated_desk": "skins/kiriko/bodies/seated_desk.webp",
        "seated_sofa_pad": "skins/kiriko/bodies/seated_sofa_pad.webp"
      },
      "heads": {
        "default": "skins/kiriko/heads/default.webp",
        "gaming_headset": "skins/kiriko/heads/gaming_headset.webp",
        "focus_glasses": "skins/kiriko/heads/focus_glasses.webp",
        "sleep_cozy": "skins/kiriko/heads/sleep_cozy.webp"
      },
      "headExpressions": {
        "default": {
          "happy": "skins/kiriko/heads/default_happy.webp",
          "surprise": "skins/kiriko/heads/default_surprise.webp",
          "down": "skins/kiriko/heads/default_down.webp"
        },
        "gaming_headset": {
          "happy": "skins/kiriko/heads/gaming_headset_happy.webp",
          "surprise": "skins/kiriko/heads/gaming_headset_surprise.webp",
          "down": "skins/kiriko/heads/gaming_headset_down.webp"
        },
        "focus_glasses": {
          "happy": "skins/kiriko/heads/focus_glasses_happy.webp",
          "down": "skins/kiriko/heads/focus_glasses_down.webp"
        }
      },
      "sceneOffsets": {
        "desk_pc": { "dx": 0, "dy": 0, "scale": 1.0 },
        "sofa_gaming": { "dx": 0, "dy": 0, "scale": 1.0 },
        "music_lounge": { "dx": 0, "dy": 0, "scale": 1.0 },
        "cafe_break": { "dx": 0, "dy": 0, "scale": 1.0 },
        "bed_sleep": { "dx": 0, "dy": 0, "scale": 1.0 }
      }
    },
    "hana": {
      "neckPivot": { "x": 160, "y": 196 },
      "hairBack": "skins/hana/parts/hair_back.webp",
      "bodies": {
        "standing": "skins/hana/bodies/standing.webp",
        "seated_desk": "skins/hana/bodies/seated_desk.webp",
        "seated_sofa_pad": "skins/hana/bodies/seated_sofa_pad.webp"
      },
      "heads": {
        "default": "skins/hana/heads/default.webp",
        "gaming_headset": "skins/hana/heads/gaming_headset.webp",
        "focus_glasses": "skins/hana/heads/focus_glasses.webp",
        "sleep_cozy": "skins/hana/heads/sleep_cozy.webp"
      },
      "headExpressions": {
        "default": {
          "happy": "skins/hana/heads/default_happy.webp",
          "surprise": "skins/hana/heads/default_surprise.webp",
          "down": "skins/hana/heads/default_down.webp"
        },
        "gaming_headset": {
          "happy": "skins/hana/heads/gaming_headset_happy.webp",
          "surprise": "skins/hana/heads/gaming_headset_surprise.webp",
          "down": "skins/hana/heads/gaming_headset_down.webp"
        },
        "focus_glasses": {
          "happy": "skins/hana/heads/focus_glasses_happy.webp",
          "down": "skins/hana/heads/focus_glasses_down.webp"
        }
      },
      "sceneOffsets": {
        "desk_pc": { "dx": 0, "dy": 0, "scale": 1.0 },
        "sofa_gaming": { "dx": 0, "dy": 0, "scale": 1.0 },
        "music_lounge": { "dx": 0, "dy": 0, "scale": 1.0 },
        "cafe_break": { "dx": 0, "dy": 0, "scale": 1.0 },
        "bed_sleep": { "dx": 0, "dy": 0, "scale": 1.0 }
      }
    },
    "2b": {
      "neckPivot": { "x": 160, "y": 176 },
      "hairBack": null,
      "bodies": {
        "standing": "skins/2b/bodies/standing.webp",
        "seated_desk": "skins/2b/bodies/seated_desk.webp",
        "seated_sofa_pad": "skins/2b/bodies/seated_sofa_pad.webp"
      },
      "heads": {
        "default": "skins/2b/heads/default.webp",
        "gaming_headset": "skins/2b/heads/gaming_headset.webp",
        "focus_glasses": "skins/2b/heads/focus_glasses.webp",
        "sleep_cozy": "skins/2b/heads/sleep_cozy.webp"
      },
      "headExpressions": {
        "default": {
          "happy": "skins/2b/heads/default_happy.webp",
          "surprise": "skins/2b/heads/default_surprise.webp",
          "down": "skins/2b/heads/default_down.webp"
        },
        "gaming_headset": {
          "happy": "skins/2b/heads/gaming_headset_happy.webp",
          "surprise": "skins/2b/heads/gaming_headset_surprise.webp",
          "down": "skins/2b/heads/gaming_headset_down.webp"
        },
        "focus_glasses": {
          "happy": "skins/2b/heads/focus_glasses_happy.webp",
          "down": "skins/2b/heads/focus_glasses_down.webp"
        }
      },
      "sceneOffsets": {
        "desk_pc": { "dx": 0, "dy": 0, "scale": 1.0 },
        "sofa_gaming": { "dx": 0, "dy": 0, "scale": 1.0 },
        "music_lounge": { "dx": 0, "dy": 0, "scale": 1.0 },
        "cafe_break": { "dx": 0, "dy": 0, "scale": 1.0 },
        "bed_sleep": { "dx": 0, "dy": 0, "scale": 1.0 }
      }
    },
    "marin": {
      "neckPivot": { "x": 160, "y": 172 },
      "hairBack": "skins/marin/parts/hair_back.webp",
      "bodies": {
        "standing": "skins/marin/bodies/standing.webp",
        "seated_desk": "skins/marin/bodies/seated_desk.webp",
        "seated_sofa_pad": "skins/marin/bodies/seated_sofa_pad.webp"
      },
      "heads": {
        "default": "skins/marin/heads/default.webp",
        "gaming_headset": "skins/marin/heads/gaming_headset.webp",
        "focus_glasses": "skins/marin/heads/focus_glasses.webp",
        "sleep_cozy": "skins/marin/heads/sleep_cozy.webp"
      },
      "headExpressions": {
        "default": {
          "happy": "skins/marin/heads/default_happy.webp",
          "surprise": "skins/marin/heads/default_surprise.webp",
          "down": "skins/marin/heads/default_down.webp"
        },
        "gaming_headset": {
          "happy": "skins/marin/heads/gaming_headset_happy.webp",
          "surprise": "skins/marin/heads/gaming_headset_surprise.webp",
          "down": "skins/marin/heads/gaming_headset_down.webp"
        },
        "focus_glasses": {
          "happy": "skins/marin/heads/focus_glasses_happy.webp",
          "down": "skins/marin/heads/focus_glasses_down.webp"
        }
      },
      "sceneOffsets": {
        "desk_pc": { "dx": 0, "dy": 0, "scale": 1.0 },
        "sofa_gaming": { "dx": 0, "dy": 0, "scale": 1.0 },
        "music_lounge": { "dx": 0, "dy": 0, "scale": 1.0 },
        "cafe_break": { "dx": 0, "dy": 0, "scale": 1.0 },
        "bed_sleep": { "dx": 0, "dy": 0, "scale": 1.0 }
      }
    },
    "yotsuba": {
      "neckPivot": { "x": 160, "y": 195 },
      "hairBack": null,
      "bodies": {
        "standing": "skins/yotsuba/bodies/standing.webp",
        "seated_desk": "skins/yotsuba/bodies/seated_desk.webp",
        "seated_sofa_pad": "skins/yotsuba/bodies/seated_sofa_pad.webp"
      },
      "heads": {
        "default": "skins/yotsuba/heads/default.webp",
        "gaming_headset": "skins/yotsuba/heads/gaming_headset.webp",
        "focus_glasses": "skins/yotsuba/heads/focus_glasses.webp",
        "sleep_cozy": "skins/yotsuba/heads/sleep_cozy.webp"
      },
      "headExpressions": {
        "default": {
          "happy": "skins/yotsuba/heads/default_happy.webp",
          "surprise": "skins/yotsuba/heads/default_surprise.webp",
          "down": "skins/yotsuba/heads/default_down.webp"
        },
        "gaming_headset": {
          "happy": "skins/yotsuba/heads/gaming_headset_happy.webp",
          "surprise": "skins/yotsuba/heads/gaming_headset_surprise.webp",
          "down": "skins/yotsuba/heads/gaming_headset_down.webp"
        },
        "focus_glasses": {
          "happy": "skins/yotsuba/heads/focus_glasses_happy.webp",
          "down": "skins/yotsuba/heads/focus_glasses_down.webp"
        }
      },
      "sceneOffsets": {
        "desk_pc": { "dx": 0, "dy": 0, "scale": 1.0 },
        "sofa_gaming": { "dx": 0, "dy": 0, "scale": 1.0 },
        "music_lounge": { "dx": 0, "dy": 0, "scale": 1.0 },
        "cafe_break": { "dx": 0, "dy": 0, "scale": 1.0 },
        "bed_sleep": { "dx": 0, "dy": 0, "scale": 1.0 }
      }
    }
  },
  "outfits": {
    "kiriko_pijama": {
      "name": "Kiriko · Pijama",
      "description": "Disfraz de pijama completo de pie y con oclusión en cama/sofá.",
      "inherits": "kiriko",
      "autoContext": ["sleeping", "yawn"],
      "defaultHead": "sleep_cozy",
      "fullBody": "skins/kiriko/outfits/pijama.webp",
      "bodies": {
        "seated_sofa_pad": "skins/kiriko/outfits/pijama.webp",
        "lying_bed": "skins/kiriko/outfits/pijama.webp"
      }
    },
    "hana_pijama": {
      "name": "Hana · Pijama",
      "description": "Disfraz de pijama completo compatible con melena trasera y cama.",
      "inherits": "hana",
      "autoContext": ["sleeping", "yawn"],
      "defaultHead": "sleep_cozy",
      "fullBody": "skins/hana/outfits/pijama.webp",
      "bodies": {
        "seated_sofa_pad": "skins/hana/outfits/pijama.webp",
        "lying_bed": "skins/hana/outfits/pijama.webp"
      }
    },
    "2b_pijama": {
      "name": "2B · Pijama",
      "description": "Disfraz de pijama nocturno heredado de 2B YoRHa.",
      "inherits": "2b",
      "autoContext": ["sleeping", "yawn"],
      "defaultHead": "sleep_cozy",
      "fullBody": "skins/2b/outfits/pijama.webp",
      "bodies": {
        "seated_sofa_pad": "skins/2b/outfits/pijama.webp",
        "lying_bed": "skins/2b/outfits/pijama.webp"
      }
    },
    "marin_pijama": {
      "name": "Marin · Pijama",
      "description": "Disfraz de pijama pastel compatible con melena rubia y cama.",
      "inherits": "marin",
      "autoContext": ["sleeping", "yawn"],
      "defaultHead": "sleep_cozy",
      "fullBody": "skins/marin/outfits/pijama.webp",
      "bodies": {
        "seated_sofa_pad": "skins/marin/outfits/pijama.webp",
        "lying_bed": "skins/marin/outfits/pijama.webp"
      }
    },
    "yotsuba_pijama": {
      "name": "Yotsuba · Pijama",
      "description": "Disfraz de pijama menta heredado de Yotsuba.",
      "inherits": "yotsuba",
      "autoContext": ["sleeping", "yawn"],
      "defaultHead": "sleep_cozy",
      "fullBody": "skins/yotsuba/outfits/pijama.webp",
      "bodies": {
        "seated_sofa_pad": "skins/yotsuba/outfits/pijama.webp",
        "lying_bed": "skins/yotsuba/outfits/pijama.webp"
      }
    }
  }
};
