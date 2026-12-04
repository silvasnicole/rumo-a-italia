# Rumo à Itália 2027

Dashboard de candidatura para graduação na Itália, hospedado de graça no GitHub Pages.

## Como funciona

- `index.html`: o dashboard. Suas edições ficam salvas **só no navegador** (localStorage). Use “Baixar backup” de vez em quando.
- `data/base.json`: dados iniciais das faculdades (sem as reservas de dinheiro).
- `data/cambio.json`: câmbio EUR e USD em reais, pela PTAX do Banco Central.
- `data/novidades.json`: sugestões da pesquisa automática. Aparecem no topo do dashboard com “Aplicar” e “Ignorar”.
- `scripts/atualizar.mjs`: atualiza o câmbio e pesquisa novidades com o Gemini (plano gratuito do Google AI Studio).
- `.github/workflows/atualizar.yml`: roda o script toda segunda-feira às 9h (Brasília). Também tem o botão “Run workflow” para rodar na hora.
- `meu-backup.json`: seus dados completos, com as reservas. **Não vai para o GitHub** (está no `.gitignore`). Use em “Restaurar backup” no dashboard.

## Rodar no computador

```
node scripts/atualizar.mjs --so-cambio
```

Com a chave do Gemini (pesquisa completa):

```
GEMINI_API_KEY=sua-chave node scripts/atualizar.mjs
```

## Limites do plano gratuito

- GitHub Actions e GitHub Pages: grátis em repositório público.
- Gemini: grátis com limite diário. A busca na web ("grounding") pode não estar liberada no plano grátis para alguns modelos. Se falhar, o log da Action mostra o erro e o câmbio continua atualizando. Dá para trocar o modelo com a variável `GEMINI_MODEL`.
- O repositório é público: não coloque dados de dinheiro ou documentos pessoais nos arquivos de `data/`.
