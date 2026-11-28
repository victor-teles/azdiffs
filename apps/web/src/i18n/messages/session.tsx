import type { ReactNode } from 'react'
import type { Translation } from '../types.ts'

export const en = {
  copy: 'Copy',
  copied: 'Copied',
  tryAgain: 'Try again',
  unknownError: 'Unknown error',
  problems: {
    noLaunchKey: {
      title: 'Open azdiffs from your terminal',
      text: 'This page needs to be opened by the azdiffs command, which signs it in.',
    },
    azNotLoggedIn: {
      title: 'Azure CLI session ended',
      text: 'Run az login in a terminal, then try again.',
    },
    azNotInstalled: {
      title: 'Azure CLI not found',
      text: 'Install the Azure CLI (https://aka.ms/azure-cli), run az login, then try again.',
    },
    azFailed: {
      title: 'The Azure CLI could not sign in',
      text: 'Check the terminal running azdiffs for the Azure CLI error, then try again.',
    },
    serverUnreachable: {
      title: 'azdiffs is not running',
      text: 'azdiffs is no longer running. Start it again with npx azdiffs.',
    },
    invalidOrganization: {
      title: 'Not an organization name',
      text: 'Azure DevOps organization names use letters, digits and hyphens.',
    },
    patMissing: {
      title: 'No token stored',
      text: (organization: string | null) =>
        `${organization ?? 'This organization'} is set up to sign in with a Personal Access Token, but none is stored. Run setup again, then try again.`,
    },
    tokenRefused: {
      title: (organization: string) => `${organization} did not accept the token`,
      text: 'Your token expired or was revoked. Run: npx azdiffs setup',
    },
    organizationRefused: {
      title: (organization: string) => `No access to ${organization}`,
      text: (who: string | undefined, organization: string) =>
        `${who === undefined ? 'Signed in' : `Signed in as ${who}`}, but this account cannot access ${organization}. If it belongs to another tenant, restart with npx azdiffs --tenant <tenant>.`,
    },
    unreachable: {
      title: 'Could not reach Azure DevOps',
    },
  },
  indicator: {
    methods: {
      'azure-cli': 'via Azure CLI',
      pat: 'via PAT',
    },
    help: 'Sign-in help',
    patStored: (organization: string | null) =>
      `azdiffs signs in to ${organization ?? ''} with a Personal Access Token stored on this computer.`,
    removeHint: (command: ReactNode) => <>To remove it, run {command} in a terminal.</>,
    cliSession: 'azdiffs signs in with your Azure CLI session. Nothing is stored by azdiffs.',
    signOutHint: (command: ReactNode) => <>To sign out, run {command} in a terminal.</>,
  },
}

export const ptBR: Translation<typeof en> = {
  copy: 'Copiar',
  copied: 'Copiado',
  tryAgain: 'Tentar de novo',
  unknownError: 'Erro desconhecido',
  problems: {
    noLaunchKey: {
      title: 'Abra o azdiffs pelo terminal',
      text: 'Esta página precisa ser aberta pelo comando azdiffs, que faz o login.',
    },
    azNotLoggedIn: {
      title: 'A sessão do Azure CLI terminou',
      text: 'Rode az login em um terminal e tente de novo.',
    },
    azNotInstalled: {
      title: 'Azure CLI não encontrado',
      text: 'Instale o Azure CLI (https://aka.ms/azure-cli), rode az login e tente de novo.',
    },
    azFailed: {
      title: 'O Azure CLI não conseguiu entrar',
      text: 'Veja o erro do Azure CLI no terminal onde o azdiffs está rodando e tente de novo.',
    },
    serverUnreachable: {
      title: 'O azdiffs não está rodando',
      text: 'O azdiffs parou de rodar. Inicie de novo com npx azdiffs.',
    },
    invalidOrganization: {
      title: 'Nome de organização inválido',
      text: 'Nomes de organização do Azure DevOps usam letras, números e hifens.',
    },
    patMissing: {
      title: 'Nenhum token salvo',
      text: (organization) =>
        `${organization ?? 'Esta organização'} está configurada para entrar com um Personal Access Token, mas não há nenhum salvo. Rode o setup de novo e tente outra vez.`,
    },
    tokenRefused: {
      title: (organization) => `${organization} não aceitou o token`,
      text: 'Seu token expirou ou foi revogado. Rode: npx azdiffs setup',
    },
    organizationRefused: {
      title: (organization) => `Sem acesso a ${organization}`,
      text: (who, organization) =>
        `${who === undefined ? 'Você está conectado' : `Você está conectado como ${who}`}, mas esta conta não tem acesso a ${organization}. Se ela for de outro tenant, reinicie com npx azdiffs --tenant <tenant>.`,
    },
    unreachable: {
      title: 'Não foi possível acessar o Azure DevOps',
    },
  },
  indicator: {
    methods: {
      'azure-cli': 'via Azure CLI',
      pat: 'via PAT',
    },
    help: 'Ajuda com o login',
    patStored: (organization) =>
      `O azdiffs entra em ${organization ?? ''} com um Personal Access Token salvo neste computador.`,
    removeHint: (command) => <>Para removê-lo, rode {command} em um terminal.</>,
    cliSession: 'O azdiffs entra com a sua sessão do Azure CLI e não salva nada.',
    signOutHint: (command) => <>Para sair, rode {command} em um terminal.</>,
  },
}

export const es: Translation<typeof en> = {
  copy: 'Copiar',
  copied: 'Copiado',
  tryAgain: 'Reintentar',
  unknownError: 'Error desconocido',
  problems: {
    noLaunchKey: {
      title: 'Abre azdiffs desde tu terminal',
      text: 'Esta página debe abrirse con el comando azdiffs, que inicia la sesión.',
    },
    azNotLoggedIn: {
      title: 'La sesión de Azure CLI terminó',
      text: 'Ejecuta az login en una terminal y vuelve a intentarlo.',
    },
    azNotInstalled: {
      title: 'No se encontró Azure CLI',
      text: 'Instala Azure CLI (https://aka.ms/azure-cli), ejecuta az login y vuelve a intentarlo.',
    },
    azFailed: {
      title: 'Azure CLI no pudo iniciar sesión',
      text: 'Revisa el error de Azure CLI en la terminal donde se ejecuta azdiffs y vuelve a intentarlo.',
    },
    serverUnreachable: {
      title: 'azdiffs no se está ejecutando',
      text: 'azdiffs ya no se está ejecutando. Vuelve a iniciarlo con npx azdiffs.',
    },
    invalidOrganization: {
      title: 'No es un nombre de organización',
      text: 'Los nombres de organización de Azure DevOps usan letras, dígitos y guiones.',
    },
    patMissing: {
      title: 'No hay ningún token guardado',
      text: (organization) =>
        `${organization ?? 'Esta organización'} está configurada para iniciar sesión con un token de acceso personal (PAT), pero no hay ninguno guardado. Vuelve a ejecutar setup y reintenta.`,
    },
    tokenRefused: {
      title: (organization) => `${organization} no aceptó el token`,
      text: 'Tu token venció o fue revocado. Ejecuta: npx azdiffs setup',
    },
    organizationRefused: {
      title: (organization) => `Sin acceso a ${organization}`,
      text: (who, organization) =>
        `${who === undefined ? 'Iniciaste sesión' : `Iniciaste sesión como ${who}`}, pero esta cuenta no puede acceder a ${organization}. Si pertenece a otro tenant, reinicia con npx azdiffs --tenant <tenant>.`,
    },
    unreachable: {
      title: 'No se pudo conectar con Azure DevOps',
    },
  },
  indicator: {
    methods: {
      'azure-cli': 'mediante Azure CLI',
      pat: 'mediante PAT',
    },
    help: 'Ayuda para iniciar sesión',
    patStored: (organization) =>
      `azdiffs inicia sesión en ${organization ?? ''} con un token de acceso personal guardado en este equipo.`,
    removeHint: (command) => <>Para eliminarlo, ejecuta {command} en una terminal.</>,
    cliSession: 'azdiffs inicia sesión con tu sesión de Azure CLI y no guarda nada.',
    signOutHint: (command) => <>Para cerrar sesión, ejecuta {command} en una terminal.</>,
  },
}
