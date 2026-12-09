"""
Cliente da API de integração do D&VFly (docs/API.md).

So biblioteca padrao: copie este arquivo para perto do lp_auto.py e importe.

    from dvfly_api import publicar_pagina
    res = publicar_pagina(template="template", nome="529-CO-W-set", html=html,
                          rodape="white", produto=8812345678901, publicar=True,
                          loja="minha-loja.myshopify.com")
    print(res["url"])

Configuracao por variavel de ambiente (nunca escreva a chave no codigo):
    DVFLY_API_KEY   a chave (gerada no servidor; veja docs/API.md §1)
    DVFLY_API_URL   opcional; padrao https://app.megaakciok.shop/api/v1
"""

import json
import os
import time
import urllib.error
import urllib.request

API_URL = os.environ.get("DVFLY_API_URL", "https://app.megaakciok.shop/api/v1").rstrip("/")


class DvflyApiError(Exception):
    """Erro devolvido pela API: .status (HTTP), .codigo, .mensagem, .resposta (o JSON inteiro)."""

    def __init__(self, status, codigo, mensagem, resposta=None):
        super().__init__(f"[{status} {codigo}] {mensagem}")
        self.status = status
        self.codigo = codigo
        self.mensagem = mensagem
        self.resposta = resposta or {}


def _chave():
    chave = os.environ.get("DVFLY_API_KEY", "").strip()
    if not chave:
        raise DvflyApiError(0, "sem_chave", "Defina a variavel de ambiente DVFLY_API_KEY com a chave da API.")
    return chave


def _pedir(metodo, caminho, corpo=None, tentativas=4):
    dados = json.dumps(corpo).encode("utf-8") if corpo is not None else None
    for tentativa in range(tentativas):
        req = urllib.request.Request(
            API_URL + caminho,
            data=dados,
            method=metodo,
            headers={
                "Authorization": "Bearer " + _chave(),
                "Content-Type": "application/json; charset=utf-8",
                "Accept": "application/json",
                "User-Agent": "dvfly-api-python/1",
            },
        )
        try:
            with urllib.request.urlopen(req, timeout=120) as resp:
                return json.loads(resp.read().decode("utf-8"))
        except urllib.error.HTTPError as e:
            texto = e.read().decode("utf-8", "replace")
            try:
                resposta = json.loads(texto)
            except ValueError:
                resposta = {"erro": {"codigo": "resposta_invalida", "mensagem": texto[:300]}}
            # 429: espera o que o servidor pediu e tenta de novo (seguro: o upsert e por nome).
            if e.code == 429 and tentativa < tentativas - 1:
                time.sleep(int(e.headers.get("Retry-After") or 10))
                continue
            erro = resposta.get("erro") or {}
            raise DvflyApiError(e.code, erro.get("codigo", "erro"), erro.get("mensagem", texto[:300]), resposta)
        except (urllib.error.URLError, TimeoutError, ConnectionError) as e:
            if tentativa < tentativas - 1:
                time.sleep(2 ** tentativa * 2)
                continue
            raise DvflyApiError(0, "rede", f"Sem resposta de {API_URL}: {e}")
    raise DvflyApiError(0, "rede", "Tentativas esgotadas.")


def testar_chave():
    """GET /api/v1: confirma a chave e lista as lojas (o 'dominio' de cada uma vai em loja=)."""
    return _pedir("GET", "")


def publicar_pagina(template, nome, html=None, html_url=None, rodape=None, produto=None,
                    publicar=False, loja=None, bloco=None, url=None, simular=False,
                    substituir_vinculo=False):
    """
    Cria (ou atualiza, se ja existe uma pagina com este nome na loja) e, com publicar=True,
    publica. Devolve o JSON da resposta: id, url, publicada, bloco, rodape, produto...
    """
    corpo = {"template": template, "nome": nome, "publicar": bool(publicar)}
    opcionais = {
        "html": html,
        "html_url": html_url,
        "rodape": rodape,
        "produto": produto,
        "loja": loja,
        "bloco": bloco,
        "url": url,
    }
    corpo.update({k: v for k, v in opcionais.items() if v is not None})
    if simular:
        corpo["simular"] = True
    if substituir_vinculo:
        corpo["substituir_vinculo"] = True
    return _pedir("POST", "/paginas", corpo)


def consultar_pagina(nome=None, loja=None, id=None):
    """GET /api/v1/paginas?id= ou ?nome=&loja="""
    from urllib.parse import urlencode
    params = {"id": id} if id else {"nome": nome, **({"loja": loja} if loja else {})}
    return _pedir("GET", "/paginas?" + urlencode(params))


if __name__ == "__main__":
    print(json.dumps(testar_chave(), ensure_ascii=False, indent=2))
