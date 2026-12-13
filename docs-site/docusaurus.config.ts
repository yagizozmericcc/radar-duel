import {themes as prismThemes} from 'prism-react-renderer';
import type {Config} from '@docusaurus/types';
import type * as Preset from '@docusaurus/preset-classic';

const PLAY = 'https://radar-duel.yeo-studio.workers.dev';

const config: Config = {
  title: 'Radar Duel',
  tagline: 'An encrypted naval strategy game on the Zama Protocol',
  favicon: 'img/logo.svg',
  future: {v4: true},
  url: 'https://radar-duel-docs.yeo-studio.workers.dev',
  baseUrl: '/',
  onBrokenLinks: 'throw',
  i18n: {defaultLocale: 'en', locales: ['en']},
  markdown: {mermaid: true},
  themes: ['@docusaurus/theme-mermaid'],
  stylesheets: [
    'https://fonts.googleapis.com/css2?family=Chakra+Petch:wght@500;600;700&family=Inter:wght@400;500;600;700&display=swap',
  ],
  presets: [
    [
      'classic',
      {
        docs: {sidebarPath: './sidebars.ts', routeBasePath: 'docs'},
        blog: false,
        theme: {customCss: './src/css/custom.css'},
      } satisfies Preset.Options,
    ],
  ],
  themeConfig: {
    image: 'img/screens/game.jpg',
    colorMode: {defaultMode: 'dark', disableSwitch: true, respectPrefersColorScheme: false},
    navbar: {
      title: 'Radar Duel',
      logo: {alt: 'Radar Duel', src: 'img/logo.svg'},
      items: [
        {type: 'docSidebar', sidebarId: 'docs', position: 'left', label: 'Docs'},
        {to: '/docs/vision', label: 'Roadmap', position: 'left'},
        {href: PLAY, label: 'Play now', position: 'right', className: 'navbar-play'},
      ],
    },
    footer: {
      style: 'dark',
      links: [
        {
          title: 'Play',
          items: [
            {label: 'Live game', href: PLAY},
            {label: 'Proof of fair play (game #3)', href: `${PLAY}/?audit=3`},
          ],
        },
        {
          title: 'Docs',
          items: [
            {label: 'Quick start', to: '/docs/play/quick-start'},
            {label: 'How FHE hides the board', to: '/docs/fhe/what-stays-hidden'},
            {label: 'Architecture', to: '/docs/developers/architecture'},
          ],
        },
        {
          title: 'Contracts',
          items: [
            {label: 'Ethereum Sepolia', href: 'https://sepolia.etherscan.io/address/0xBAbd53156F1F7Aa38495F10354703f9501dcf31F'},
            {label: 'Polygon Amoy', href: 'https://amoy.polygonscan.com/address/0x6db1131C8d833CA0F167f7B8DBd24a93cA22Abf7'},
          ],
        },
      ],
      copyright: `Radar Duel · Zama Developer Program, Season 5: Confidential Gaming`,
    },
    prism: {theme: prismThemes.github, darkTheme: prismThemes.dracula, additionalLanguages: ['solidity', 'bash']},
    mermaid: {
      theme: {dark: 'base', light: 'base'},
      options: {
        fontFamily: 'Inter, system-ui, sans-serif',
        themeVariables: {
          darkMode: true,
          background: '#07131d',
          primaryColor: '#0d2231',
          primaryTextColor: '#e7f4fa',
          primaryBorderColor: '#ffd208',
          secondaryColor: '#13283a',
          tertiaryColor: '#081722',
          lineColor: '#8ba6b5',
          textColor: '#e7f4fa',
          mainBkg: '#0d2231',
          nodeBorder: '#ffd208',
          clusterBkg: '#081722',
          clusterBorder: 'rgba(140,220,255,0.3)',
          edgeLabelBackground: '#07131d',
          actorBkg: '#0d2231',
          actorBorder: '#ffd208',
          actorTextColor: '#e7f4fa',
          actorLineColor: '#56707e',
          signalColor: '#c6dbe5',
          signalTextColor: '#e7f4fa',
          labelBoxBkgColor: '#0d2231',
          labelBoxBorderColor: '#ffd208',
          labelTextColor: '#e7f4fa',
          noteBkgColor: '#2a2408',
          noteBorderColor: '#ffd208',
          noteTextColor: '#ffe366',
          activationBkgColor: '#13283a',
          sequenceNumberColor: '#0b0b0b',
          cScale0: '#ffd208',
          cScale1: '#3ee6a8',
          cScale2: '#4fd8ff',
          cScale3: '#ff4d6a',
          cScaleLabel0: '#0b0b0b',
          cScaleLabel1: '#0b0b0b',
          cScaleLabel2: '#0b0b0b',
          cScaleLabel3: '#0b0b0b',
        },
      },
    },
  } satisfies Preset.ThemeConfig,
};

export default config;
