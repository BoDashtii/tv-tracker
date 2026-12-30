// Questions asked in the terminal window.

import readline from 'node:readline';

export function ask(question, input = process.stdin, output = process.stdout) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input, output, terminal: !!input.isTTY });
    let done = false;
    rl.question(question, (answer) => { done = true; rl.close(); resolve(answer); });
    rl.on('close', () => { if (!done) resolve(''); });
  });
}

// Reads a line showing only dots, so the passcode never appears on screen.
export function askHidden(question, input = process.stdin, output = process.stdout) {
  if (!input.isTTY) throw new Error('Open this in a normal terminal window, so the passcode can be typed privately');
  return new Promise((resolve) => {
    let text = '';
    const done = () => {
      input.off('data', onData);
      input.setRawMode(false);
      input.pause();
      output.write('\n');
    };
    function onData(chunk) {
      for (const ch of String(chunk)) {
        if (ch === '\r' || ch === '\n') { done(); resolve(text); return; }
        if (ch === '\u0003') { done(); process.exit(130); } // Ctrl+C
        if (ch === '\u007f' || ch === '\b') {
          if (text) { text = [...text].slice(0, -1).join(''); output.write('\b \b'); }
        } else if (ch >= ' ') {
          text += ch;
          output.write('•');
        }
      }
    }
    output.write(question);
    input.setEncoding('utf8');
    input.setRawMode(true);
    input.on('data', onData);
    input.resume();
  });
}

const OBVIOUS = ['password', 'passcode', '12345678', '123456789', '1234567890', 'qwertyui', 'qwerty123', 'iloveyou', 'tvtracker'];
export function passcodeProblem(code) {
  if (code.length < 8) return 'Too short: use at least 8 characters.';
  if (code.length > 200) return 'Too long: use 200 characters or fewer.';
  if (code !== code.trim()) return 'Leave out spaces at the start and end: phones add and drop those.';
  if (/^(.)\1+$/.test(code) || OBVIOUS.includes(code.toLowerCase())) return 'That one is too easy to guess.';
  return null;
}
