// Ask only the installed local Ollama model. Never load or execute generated files here.
import { readFileSync, writeFileSync } from 'node:fs';
const brief = readFileSync(new URL(process.env.BRIEF || 'brief.txt', import.meta.url), 'utf8');
const [version = '1', previous, feedback] = process.argv.slice(2);
if (!/^\d+$/.test(version)) throw Error('expected a numeric version');
const messages = [{ role: 'user', content: brief }];
if (previous && feedback)
  messages.push(
    { role: 'assistant', content: readFileSync(previous, 'utf8') },
    { role: 'user', content: readFileSync(feedback, 'utf8') },
  );
const request = {
  model: 'qwen2.5-coder:7b',
  messages,
  stream: false,
  options: { seed: 42, temperature: 0.35, num_ctx: 8192, num_predict: 3000 },
};
const response = await fetch('http://127.0.0.1:11434/api/chat', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(request),
  signal: AbortSignal.timeout(300000),
});
if (!response.ok) throw Error(await response.text());
const reply = await response.json();
const file = new URL('draft-' + version + '.txt', import.meta.url);
writeFileSync(file, reply.message.content, { flag: 'wx' });
console.log(file.pathname, reply.model, reply.eval_count, reply.done_reason);
