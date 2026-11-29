import { Prism } from 'prism-react-renderer';

// Prism language components register themselves on a global `Prism`. Expose the instance used
// by prism-react-renderer so the grammars imported after this module extend it.
(globalThis as { Prism?: typeof Prism }).Prism = Prism;
