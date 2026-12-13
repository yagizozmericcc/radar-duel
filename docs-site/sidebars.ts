import type {SidebarsConfig} from '@docusaurus/plugin-content-docs';

const sidebars: SidebarsConfig = {
  docs: [
    'intro',
    {type: 'category', label: 'Play', collapsed: false, items: ['play/quick-start', 'play/rules']},
    {type: 'category', label: 'Confidentiality & fairness', collapsed: false, items: ['fhe/what-stays-hidden', 'fhe/fair-play', 'fhe/spectators']},
    'networks',
    {type: 'category', label: 'Developers', collapsed: false, items: ['developers/architecture', 'developers/run-locally']},
    'vision',
  ],
};

export default sidebars;
