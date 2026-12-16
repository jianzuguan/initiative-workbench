import { concat, downsample, encodeWav, toBase64 } from './wav.ts';

/** A recording in progress: stop it to get a base64 16 kHz mono WAV, or cancel it. */
export type Recording = { stop(): Promise<string>; cancel(): void };

/**
 * Records from the microphone with the Web Audio API (the browser asks for permission the first
 * time). Raw samples are kept and turned into a WAV on stop, so the server needs no audio tools.
 */
export async function startRecording(): Promise<Recording> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true } });
  let context: AudioContext;
  try {
    context = new AudioContext();
    // Waiting for the permission prompt can use up the click's autoplay allowance, which would
    // leave the context suspended and the recording silent.
    await context.resume();
  } catch (error) {
    for (const track of stream.getTracks()) track.stop();
    throw error;
  }
  const source = context.createMediaStreamSource(stream);
  // ScriptProcessor is deprecated but needs no separate worklet file, and is enough for speech.
  const processor = context.createScriptProcessor(4096, 1, 1);
  const chunks: Float32Array[] = [];
  processor.onaudioprocess = (event) => chunks.push(new Float32Array(event.inputBuffer.getChannelData(0)));
  source.connect(processor);
  processor.connect(context.destination);
  const close = () => {
    processor.disconnect();
    source.disconnect();
    for (const track of stream.getTracks()) track.stop();
    return context.close();
  };
  return {
    async stop() {
      await close();
      return toBase64(encodeWav(downsample(concat(chunks), context.sampleRate)));
    },
    cancel() {
      void close();
    },
  };
}
