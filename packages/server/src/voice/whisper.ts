import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { access, mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

/** Turns a 16 kHz mono WAV recording into text. `prompt` primes it with words to expect. */
export type Transcriber = (wav: Buffer, prompt: string) => Promise<string>;

/** Runs a program and returns its standard output (`execFile`, injectable for tests). */
export type RunFile = (file: string, args: string[]) => Promise<string>;

/** Voice isn't set up on this machine: no whisper binary or no model. The message says what to do. */
export class VoiceUnavailable extends Error {}

const runFile: RunFile = (file, args) =>
  new Promise((resolve, reject) => {
    execFile(file, args, { maxBuffer: 10_000_000, timeout: 120_000 }, (error, stdout) =>
      error ? reject(error) : resolve(stdout),
    );
  });

/** The whisper.cpp command line for one recording. Flags from whisper.cpp's `whisper-cli --help`. Pure. */
export function whisperArgs(options: { model: string; file: string; language: string; prompt: string }): string[] {
  const args = ['-m', options.model, '-f', options.file, '-l', options.language, '--no-timestamps', '--no-prints'];
  return options.prompt ? [...args, '--prompt', options.prompt] : args;
}

/**
 * Transcribes with the whisper.cpp CLI. The recording goes to a temporary file (whisper reads
 * files, not stdin) that is deleted afterwards, whatever happens.
 */
export function createWhisperTranscriber(options: {
  binary: string;
  model: string;
  language: string;
  tmpDir: string;
  run?: RunFile;
}): Transcriber {
  const run = options.run ?? runFile;
  return async (wav, prompt) => {
    await access(options.model).catch(() => {
      throw new VoiceUnavailable(
        `No whisper model at ${options.model}. Download one (e.g. ggml-base.en.bin) and put it there, or set voice.model in config.json. See docs/running.md, "Voice input".`,
      );
    });
    await mkdir(options.tmpDir, { recursive: true });
    const file = join(options.tmpDir, `${randomUUID()}.wav`);
    await writeFile(file, wav);
    try {
      const out = await run(
        options.binary,
        whisperArgs({ model: options.model, file, language: options.language, prompt }),
      );
      return out.trim();
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        throw new VoiceUnavailable(
          `whisper.cpp isn't installed: "${options.binary}" was not found. See docs/running.md, "Voice input".`,
        );
      }
      throw error;
    } finally {
      await rm(file, { force: true });
    }
  };
}

/** For the fake engine: always "hears" the same thing, so the UI can be tried and tested without a microphone. */
export const fakeTranscriber: Transcriber = async () => 'um so the idea is to add a dark theme uh for the inbox';
