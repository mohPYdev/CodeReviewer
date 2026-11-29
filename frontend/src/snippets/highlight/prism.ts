// Order matters: the global must exist before the grammar modules run.
import './prism-global.ts';
import 'prismjs/components/prism-java';
import 'prismjs/components/prism-csharp';
import 'prismjs/components/prism-ruby';
import 'prismjs/components/prism-bash';
import 'prismjs/components/prism-markup-templating';
import 'prismjs/components/prism-php';
import { Prism } from 'prism-react-renderer';

export { Prism };

/** Snippet language ids that differ from Prism grammar names. */
const GRAMMAR_ALIASES: Record<string, string> = { shell: 'bash', html: 'markup' };

/** Prism grammar for a snippet language, or undefined (render as plain text). */
export function grammarFor(language: string): string | undefined {
  const name = GRAMMAR_ALIASES[language] ?? language;
  return Prism.languages[name] ? name : undefined;
}
