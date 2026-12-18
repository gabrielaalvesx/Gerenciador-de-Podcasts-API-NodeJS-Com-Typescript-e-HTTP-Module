<h1 align="center">Onda • Estúdio de podcasts</h1>
<p align="center">
  Organize seu catálogo, publique episódios em um feed RSS local e acompanhe as reproduções no player.
</p>
<p align="center">
  <strong>Node.js 24+</strong> &nbsp; · &nbsp; TypeScript &nbsp; · &nbsp; HTTP nativo &nbsp; · &nbsp; SQLite &nbsp; · &nbsp; Web Audio
</p>
<p align="center">
  <a href="https://onda-podcasts-gabriela-v2.youtubekiki192.chatgpt.site"><strong>Abrir demonstração</strong></a>
  &nbsp; · &nbsp;
  <a href="docs/Onda-Demo.mp4"><strong>▶ Vídeo completo com áudio (2min40s)</strong></a>
  &nbsp; · &nbsp;
  <a href="#execução-local">Rodar a API</a>
</p>

<p align="center">
  <a href="docs/Onda-Demo.mp4"><img src="docs/previa.gif" width="590" alt="Prévia do Onda com cadastro de episódio, reprodução de áudio e busca na biblioteca"></a>
</p>

## Experimente o Onda

Abra a [demonstração pública](https://onda-podcasts-gabriela-v2.youtubekiki192.chatgpt.site), toque uma das três vinhetas e avance até a metade pela onda sonora. Depois, abra **Histórico** e **Audiência**. Cada início de reprodução aparece no histórico e alimenta os gráficos. Avançar a faixa ou retomar uma pausa mantém a mesma contagem.

| Ambiente | Onde os dados ficam | O que explorar |
| --- | --- | --- |
| Demonstração pública e vídeo | Navegador de cada visitante | Catálogo, player, assinaturas, favoritos e gráficos |
| Projeto deste repositório | SQLite e arquivos no computador | Interface, API HTTP, envio de MP3, streaming parcial e RSS com áudio |

A demonstração funciona de forma independente. Para testar o backend, execute o projeto localmente.

## Do catálogo à audiência

| Biblioteca | Audiência |
| --- | --- |
| [![Biblioteca com capas, controles de episódio e player](docs/painel.png)](docs/painel.png) | [![Inícios de reprodução por dia e por podcast](docs/audiencia.png)](docs/audiencia.png) |

- **Catálogo** — cadastre podcasts, personalize as capas e pesquise por título, nome ou categoria.
- **Episódios** — envie MP3 de até 100 MB, edite o título, transfira um episódio entre podcasts ou confirme a exclusão.
- **Player** — controle volume e posição com uma onda sonora desenhada em tempo real pela Web Audio API.
- **Biblioteca pessoal** — assine podcasts, marque favoritos e consulte os 100 inícios de reprodução mais recentes.
- **Audiência** — compare os últimos sete dias e o total de cada podcast. A métrica mede inícios de reprodução. O projeto não identifica ouvintes únicos nem calcula tempo de escuta.

## Execução local

Use **Node.js 24 ou superior** e npm. Na pasta que contém `package.json`, execute os comandos abaixo.

```sh
npm ci
npm start
```

Abra [127.0.0.1:3333](http://127.0.0.1:3333). Na primeira inicialização, o Onda cria o banco e inclui três podcasts fictícios. Para testar um envio, clique em **Enviar episódio** e escolha [uma vinheta de exemplo](samples/1.mp3).

| Variável | Padrão | Uso |
| --- | --- | --- |
| `PORT` | `3333` | Porta do servidor local |
| `DEMO` | Ativada | Use `0` antes da primeira execução para iniciar com a biblioteca vazia |

No PowerShell, defina as variáveis antes de iniciar, por exemplo, `$env:PORT = "4000"`. Para encerrar o servidor, pressione **Ctrl+C**.

## Como o backend funciona

O servidor usa `node:http` para receber requisições e `node:sqlite` para persistir os dados. O Node.js executa o TypeScript diretamente. As dependências do npm são usadas no desenvolvimento.

| Arquivo | Responsabilidade |
| --- | --- |
| [src/server.ts](src/server.ts) | Inicialização, porta e configuração da demonstração |
| [src/app.ts](src/app.ts) | Rotas, validação, upload e entrega parcial dos arquivos |
| [src/catalog.ts](src/catalog.ts) | Tabelas, registros de reprodução e geração de RSS |
| [public/app.js](public/app.js) | Interface, player e gráficos |
| [test/api.test.ts](test/api.test.ts) | Testes de integração HTTP com banco temporário |

**Por que separar o áudio da contagem?** Ao avançar uma faixa, o navegador pode pedir outro trecho do MP3. A rota de áudio aceita o cabeçalho `Range` e devolve o trecho com HTTP `206`. O player registra o início em uma requisição separada. Assim, buscar outra posição não infla o gráfico.

## Teste a API

Com o servidor ativo, abra outro PowerShell na raiz do projeto. Este exemplo cria um podcast, envia uma vinheta e consulta os episódios usando o identificador retornado pela API.

```powershell
$api = 'http://127.0.0.1:3333/api'
$podcast = Invoke-RestMethod -Method Post -Uri "$api/podcasts" -ContentType 'application/json' -Body '{"name":"DevCast Brasil","category":"Tecnologia"}'
Invoke-RestMethod -Method Post -Uri "$api/podcasts/$($podcast.id)/episodes?title=Piloto" -ContentType 'audio/mpeg' -InFile '.\samples\1.mp3'
Invoke-RestMethod -Uri "$api/episodes?showId=$($podcast.id)" | Format-Table
```

<details>
<summary><strong>Consultar todas as rotas</strong></summary>

Substitua `{id}` pelo identificador do recurso. Use `application/json` para corpos JSON.

| Método | Caminho | Operação |
| --- | --- | --- |
| GET / POST | `/api/podcasts` | Listar ou criar com `name` e `category` |
| GET / PUT / DELETE | `/api/podcasts/{id}/cover` | Consultar, enviar ou remover capa JPG, PNG ou WebP de até 5 MB |
| PUT / DELETE | `/api/podcasts/{id}/subscription` | Assinar ou cancelar |
| GET | `/api/podcasts/{id}/feed.xml` | Obter RSS 2.0 |
| POST | `/api/podcasts/{id}/episodes?title=Piloto` | Enviar MP3 binário com `audio/mpeg` e `Content-Length` |
| GET | `/api/episodes?q=piloto&showId=1` | Listar episódios com filtros opcionais |
| PATCH / DELETE | `/api/episodes/{id}` | Editar com `title` e `showId` opcional ou excluir |
| PUT / DELETE | `/api/episodes/{id}/favorite` | Favoritar ou remover dos favoritos |
| GET / HEAD | `/audio/{id}` | Obter áudio, intervalo de bytes ou cabeçalhos |
| POST | `/api/episodes/{id}/plays` | Registrar início com JSON `{}` |
| GET | `/api/history` | Consultar os 100 registros mais recentes |
| GET | `/api/audience` | Consultar totais diários das últimas 31 × 24 horas |

</details>

## Qualidade e testes

```sh
npm run check
npm test
```

Os **10 testes de integração** cobrem validações, duplicatas, MP3, RSS, filtros, intervalos de bytes, persistência após reinício, origem das requisições, audiência, capas, favoritos, edição e exclusão. O [fluxo do GitHub Actions](.github/workflows/testes.yml) executa a verificação de tipos e os testes a cada push ou pull request.

Para desenvolver com reinício automático, use `npm run dev`.

## Armazenamento e limites

O servidor local escuta em `127.0.0.1` e usa um perfil compartilhado, sem autenticação. Os endereços de áudio e RSS são locais. A validação de MP3 verifica tamanho, tipo e cabeçalho inicial. A exclusão de um episódio remove o áudio e os registros associados.

Para fazer backup, encerre o servidor e copie a pasta `data/`. O Git ignora essa pasta para manter o banco e os uploads pessoais fora do repositório.

---

Projeto de estudo em Node.js e TypeScript para o desafio de podcasts da DIO. [Ver perfil no GitHub](https://github.com/gabrielaalvesx)
