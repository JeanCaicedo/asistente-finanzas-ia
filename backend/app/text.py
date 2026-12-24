"""Utilidades de texto: comparación sin tildes y por palabras completas."""
from __future__ import annotations

import re
import unicodedata


def normalize(text: str) -> str:
    """Minúsculas, sin espacios en los extremos y sin tildes."""
    text = text.lower().strip()
    text = unicodedata.normalize("NFD", text)
    return "".join(c for c in text if unicodedata.category(c) != "Mn")


def contains_word(text: str, word: str) -> bool:
    """True si `word` aparece como palabra completa (admite plural en -s o -es).

    Ambos textos deben venir normalizados. Así "bar" está en "bar la 70" pero no en
    "barranquilla". Los dígitos y símbolos cuentan como separador ("uber*trip").
    """
    return re.search(rf"(?<![a-z]){re.escape(word)}(?:s|es)?(?![a-z])", text) is not None
