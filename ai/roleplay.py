"""Acotaciones de rol, «(se sonroja)» o «*sonríe*»: se quitan de las respuestas.

En la duda, el texto se queda: ver una acotación suelta molesta menos que perder un dato
(«(IVA incluido)»), un argumento (`print(x)`) o una palabra resaltada («*importante*»).
Solo se quita lo que empieza por un gesto conocido, y nunca dentro de código.
"""

import re

# Bloques ``` (aunque queden sin cerrar) y código en línea
FENCE_PATTERN = re.compile(r"```.*?(?:```|\Z)", re.DOTALL)
CODE_PATTERN = re.compile(FENCE_PATTERN.pattern + r"|`[^`\n]+`", re.DOTALL)

# Gestos que casi nunca abren un paréntesis con información; admiten complemento («suspira hondo»)
_GESTURES = (
    r"sonr[ií]e(?:ndo)?|sonr[ií]o|r[ií]e(?:ndo)?|sonroj\w+|ruboriz\w+|gui[ñn](?:a|o|ando)|"
    r"suspir(?:a|o|ando)|susurr(?:a|o|ando)|asiente|asintiendo|parpade(?:a|o|ando)|"
    r"bostez(?:a|o|ando)|solloz(?:a|o|ando)|aplaud(?:e|o|iendo)|te abraza|"
    r"giggl\w+|laugh(?:s|ing)|smil(?:es|ing)|wink(?:s|ing)|blush(?:es|ing)|sigh(?:s|ing)|nods?"
)
# Lo que también puede ser información («se levanta a las 7», «risas enlatadas») solo cuenta
# si la acotación es exactamente esto
_WHOLE = (
    r"(?:se|me) (?:acerc|acomod|enco[gj]|emocion|estir|inclin|tap|muerd|sient|levant|cruz|"
    r"estremec)\w*(?: (?:un poco|despacio|hacia (?:ti|atrás|adelante)|a ti|de (?:hombros|brazos)|"
    r"(?:la|el|los|las) (?:cara|boca|pelo|labios?|ojos|brazos|mejillas)))?"
    r"|(?:se|me) (?:queda|quedo) (?:mirándote|pensando|pensativa|callada)"
    r"|(?:se|me) (?:pone|pongo) (?:roj|nervios|trist|content)\w+"
    r"|(?:risas?|risitas?|carcajadas?)(?: (?:nervios|t[ií]mid|malvad|suave)\w*)?"
    r"|(?:nervios|avergonzad|emocionad|pensativ|t[ií]mid|sorprendid)[ao]"
)
# Una cifra o unos dos puntos delatan un dato: «(risa: 40 %)»
_ACTION = rf"[ \t]*(?:(?:(?:se|me|te|le) )?(?:{_GESTURES})\b[^()*\n\d:]*|(?:{_WHOLE})[ \t.…!~]*)"
_STAGE = re.compile(
    rf"(?P<code>{CODE_PATTERN.pattern})"
    rf"|(?<!\w)\({_ACTION}\)"
    rf"|(?<![\w*])\*{_ACTION}\*(?![\w*])",
    re.DOTALL | re.IGNORECASE,
)
# **negrita** y *cursiva*: los chats muestran texto plano, así que sobran las marcas. Deben
# envolver palabras: «src/*.c», «(a+b)*(c+d)*2» o «count(*)» no son énfasis
_EMPHASIS = re.compile(
    rf"(?P<code>{CODE_PATTERN.pattern})"
    r"|(?:(?<=[\s¡¿(«\"'])|(?<![\s\S]))(?P<mark>\*{1,3})(?=[\w¡¿])"
    r"(?P<inner>[^*\n]*[\w.,:;!?…%)])(?P=mark)(?![\w*/])",
    re.DOTALL,
)


def strip_roleplay(text: str) -> str:
    """Quita acotaciones y marcas de énfasis; el código y los demás paréntesis no se tocan."""
    text = _STAGE.sub(lambda m: m["code"] or "", text)
    return _EMPHASIS.sub(lambda m: m["code"] or m["inner"], text)
