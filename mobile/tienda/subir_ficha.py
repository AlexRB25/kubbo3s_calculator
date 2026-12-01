"""Sube la ficha de Google Play (es-419) desde ficha-google-play.md y google_play/. No toca las versiones.

  python subir_ficha.py --probar   -> lo arma y lo valida, pero descarta el cambio
  python subir_ficha.py            -> lo confirma
La llave de la cuenta de servicio está en ~/.playconsole.json (no se imprime).
"""
import glob
import os
import re
import sys

from google.oauth2 import service_account
from googleapiclient.discovery import build
from googleapiclient.http import MediaFileUpload

PKG, LANG = "com.kubbo3d.app", "es-419"
DIR = os.path.dirname(os.path.abspath(__file__))
G = os.path.join(DIR, "google_play")

md = open(os.path.join(DIR, "ficha-google-play.md"), encoding="utf-8").read().replace("\r", "")


def seccion(nombre):
    return re.search(r"## %s[^\n]*\n\n(.*?)(?=\n## |\Z)" % nombre, md, re.S).group(1).strip()


title = re.search(r"Nombre de la app[^|]*\| ([^|]+?) \|", md).group(1)
short = seccion("Descripción breve").split("\n")[0]
full = seccion("Descripción completa")
assert len(title) <= 30 and len(short) <= 80 and len(full) <= 4000
tel = sorted(glob.glob(os.path.join(G, "telefono", "*.png")))
tab = sorted(glob.glob(os.path.join(G, "tableta", "*.png")))
assert 2 <= len(tel) <= 8 and len(tab) <= 8

cr = service_account.Credentials.from_service_account_file(
    os.path.expanduser("~/.playconsole.json"), scopes=["https://www.googleapis.com/auth/androidpublisher"])
s = build("androidpublisher", "v3", credentials=cr, cache_discovery=False).edits()
e = s.insert(packageName=PKG, body={}).execute()["id"]
ok = False
try:
    s.listings().update(packageName=PKG, editId=e, language=LANG, body={
        "language": LANG, "title": title, "shortDescription": short, "fullDescription": full}).execute()
    for tipo, files in [("icon", [G + "/icono_512.png"]), ("featureGraphic", [G + "/destacada_1024x500.png"]),
                        ("phoneScreenshots", tel), ("sevenInchScreenshots", tab), ("tenInchScreenshots", tab)]:
        s.images().deleteall(packageName=PKG, editId=e, language=LANG, imageType=tipo).execute()
        for f in files:
            s.images().upload(packageName=PKG, editId=e, language=LANG, imageType=tipo,
                              media_body=MediaFileUpload(f, mimetype="image/png")).execute()
        print(tipo, len(files))
    s.validate(packageName=PKG, editId=e).execute()
    print("válida:", title, "|", short, "|", len(full))
    if "--probar" not in sys.argv:
        s.commit(packageName=PKG, editId=e).execute()
        ok = True
        print("ficha confirmada")
finally:
    if not ok:
        s.delete(packageName=PKG, editId=e).execute()
