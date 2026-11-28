# TabNews

**Quando:** quinta, 03/12/2026, 9h. **Mídia:** `demo.gif`, por link direto do GitHub.

O TabNews valoriza conteúdo que ensina alguma coisa. Por isso o texto explica como o
app funciona por dentro, e o pedido de teste fica no fim. Confira no dia se a
comunidade ainda usa o prefixo "Pitch:" no título de divulgação de projeto.

## Título

```
Pitch: azdiffs, revisão de pull requests do Azure DevOps pelo teclado, rodando na sua máquina
```

## Texto

````markdown
Reviso pull requests no Azure DevOps todo dia e sentia falta de uma tela de revisão rápida, daquelas que quem usa GitHub tem com DiffsHub e pulls.review. Construí uma para o Azure Repos e abri o código.

![Demonstração do azdiffs](https://raw.githubusercontent.com/victor-teles/azdiffs/main/.github/assets/demo.gif)

## Como se usa

```sh
az login
npx azdiffs
```

O comando lista no terminal os PRs que esperam sua revisão. Você escolhe um e ele abre no navegador, com diff, comentários, sugestões de mudança, voto e o botão de completar o PR. A interface está em português.

## Como funciona por dentro

O CLI sobe um servidor em `127.0.0.1` que faz duas coisas: serve a página e entrega a ela um token da sua sessão do Azure CLI. Dali em diante é o navegador que chama a API REST do Azure DevOps. Não existe serviço hospedado, e o servidor local nunca vê o conteúdo do repositório.

O endpoint do token confere os cabeçalhos `Host` e `Origin` e exige uma chave aleatória criada na primeira execução. A CSP da página só permite conexão com o servidor local e com o Azure DevOps.

## Conflito de merge

Esta é a parte de que mais gosto. O conflito se resolve no navegador, bloco por bloco: você combina as duas mudanças, fica com uma das branches ou escolhe linha por linha. A resolução fica salva no pull request e entra no merge para a branch de destino. A branch de origem não muda, o que ajuda quando a feature precisa entrar numa `dev` compartilhada sem trazer a `dev` para dentro dela.

## O que ainda falta

- Só funciona com Azure DevOps Services. O Server, on-premises, ainda não.
- Revisões atribuídas apenas a um time ainda não aparecem na fila.
- A extensão de navegador que redireciona os links do Azure DevOps ainda não está nas lojas.

O projeto tem licença MIT e o pacote publicado não tem dependências em tempo de execução.

Repositório: https://github.com/victor-teles/azdiffs

Se você usa Azure DevOps no trabalho, rode no seu próximo review e me conte o que incomodou. Quero corrigir isso antes do lançamento em inglês.
````

## Antes de publicar

- `[confirmar: "reviso pull requests no Azure DevOps todo dia" é verdade]`
- `[confirmar: "a parte de que mais gosto" é a sua opinião; se não for, troque a frase]`
- Tire da lista "O que ainda falta" o que já foi resolvido.
- O GIF só aparece se o arquivo estiver na branch `main` do GitHub.
