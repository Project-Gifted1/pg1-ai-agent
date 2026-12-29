// PG1 voice, phase 2: hands-free conversation with barge-in.
//
// Everything that decides *when* the operator is talking lives here, with no
// DOM and no browser globals, so tests can drive it with fake frames and a
// fake clock (tests/voice-conversation.test.mjs). public/index.html wires it
// to the real microphone, the speech recogniser and the chat composer.
//
//   mic ─▶ AudioWorklet (public/voice/vad-worklet.js) ─▶ frame assembler
//       ─▶ 512-sample frames at 16 kHz ─▶ VAD (Silero via onnxruntime-web,
//       energy detector as the fallback) ─▶ speech probability per frame
//       ─▶ turn tracker ─▶ turn_start / turn_end / barge_in events
//
// Speech-to-text stays with the browser's own recogniser: its transcript is
// the only thing that leaves this module, as the message sent to PG1. No
// audio is kept anywhere: frames are scored and dropped.
//
// Two ways of sharing the microphone (micMode):
//
//   'shared'     the mic stream above stays open while the recogniser runs,
//                and the detector decides when a turn ends. Desktop Chrome.
//   'exclusive'  the recogniser and our stream cannot both have the mic.
//                Android Chrome hands recognition to the system speech
//                service, a separate process, and the platform gives the
//                microphone to one of them: our stream got the audio and the
//                recogniser heard silence ("Listening", but nothing was ever
//                sent). In this mode no stream is held while recognising:
//                the recogniser's own events (speechstart, results, speechend,
//                end) drive the turn, with the end-of-turn rule applied to
//                the timing of its results. Our own stream is opened only for
//                barge-in while PG1 is speaking, when the recogniser is off.
//
// The page picks 'exclusive' on Android. Everywhere else it starts 'shared'
// and switches to 'exclusive' on evidence of contention: an audio-capture
// error, no-speech moments after a start, or a turn the detector heard that
// the recogniser transcribed as nothing, twice.
//
// Android's recogniser also re-sends the whole phrase heard so far on each
// update ("what's", "what's in", "what's in my error log", every one of them
// final), revises words it has already delivered ("whats in" becomes "what's
// in my error log"), can hand the same final back again after a restart, and
// delivers results after a turn was sent. Each turn's transcript therefore
// lives in a buffer (createTranscriptBuffer) that compares results word by
// word (case, punctuation and apostrophes aside): a result whose opening
// words substantially overlap the latest phrase, or that contains it, is a
// revision and replaces it; a repeat or a shorter version is dropped; only
// something new is appended. The live guess is a separate preview that is
// overwritten on every update, the buffer is emptied whenever a turn starts
// (after a send, a barge-in, start and stop), and a result that repeats the
// turn just sent is dropped. Exclusive mode runs the recogniser with
// continuous off: one utterance per session. A session that ends with the
// operator's words in it does not end the turn: the recogniser restarts at
// once and the turn stays open for the end-of-turn window (1.5 s there, 0.8 s
// with the detector), so a pause mid-sentence joins two sessions into one
// message. "send" or "over" at the end of a final result sends at once.
//
// The wrapper hands the global object to the factory as `root`: the factory
// is its own function, so it cannot see the wrapper's parameters, and the
// browser helpers below (openMicrophone, loadOnnxRuntime, the phrase hints)
// read navigator, document, AudioContext and friends from `root`. Chrome
// surfaced this as the toast "root is not defined" when the factory took no
// argument (PR #236). The tests load this file in a vm context whose global
// object is the context itself, so the same `root` works there.
(function (root, factory) {
  const api = factory(root);
  root.PG1Voice = api;
  if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this), function (root) {
  'use strict';

  const DEFAULTS = Object.freeze({
    sampleRate: 16000,
    frameSamples: 512,          // 32 ms at 16 kHz, what Silero expects
    speechThreshold: 0.5,       // speech probability that starts a turn
    releaseThreshold: 0.35,     // ...and the lower one that keeps it going
    bargeInThreshold: 0.85,     // higher while PG1 is talking (speaker echo)
    bargeInSustainMs: 300,      // sustained speech needed to interrupt
    bargeInGapMs: 100,          // a dip shorter than this does not reset it
    minTurnSpeechMs: 150,       // shorter blips are ignored
    endOfTurnSilenceMs: 800,    // silence that ends the operator's turn (shared: the detector's clock)
    exclusiveEndOfTurnSilenceMs: 1500, // ...and in exclusive mode, timed from the recogniser's results and session ends
    endOfTurnOverrideMs: null,  // the operator's "End of turn" setting, when set: both modes use it
    maxAlternatives: 3,         // recogniser alternatives per result; the most confident one is used
    finalGraceMs: 1500,         // wait this long for the recogniser's final text
    autoOffSilenceMs: 120000,   // 2 minutes without speech switches off
    echoThreshold: 0.8,         // transcript this similar to PG1's speech is echo
    micMode: 'shared',          // 'shared' | 'exclusive', see the header
    pollMs: 100,                // how often playback and idleness are checked
    restartMinMs: 100,          // recogniser restart after a healthy session
    restartMaxMs: 5000,         // ...and the cap after repeated failures
    healthySessionMs: 3000,     // a session this long without results is fine
    contentionWindowMs: 4000,   // no-speech sooner than this after start: contention
    emptyTurnsForContention: 2, // detector turns with no transcript before switching
    staleResultMs: 3000         // a result this soon after a send that repeats it is the recogniser
  });

  // ---------------------------------------------------------------------------
  // Frame assembly: any input rate, any block size -> fixed frames at 16 kHz.

  // Linear-interpolation resampler that cuts the stream into frames of
  // `frameSamples` and hands each one to onFrame as a fresh Float32Array.
  function createFrameAssembler(inputRate, onFrame, opts = {}) {
    const targetRate = opts.sampleRate || DEFAULTS.sampleRate;
    const frameSamples = opts.frameSamples || DEFAULTS.frameSamples;
    const ratio = inputRate / targetRate;
    let frame = new Float32Array(frameSamples);
    let filled = 0;
    let pos = 0;        // fractional read position in the current block
    let prev = 0;       // last sample of the previous block
    const emit = (v) => {
      frame[filled++] = v;
      if (filled === frameSamples) {
        const out = frame;
        frame = new Float32Array(frameSamples);
        filled = 0;
        onFrame(out);
      }
    };
    return {
      push(block) {
        const n = block.length;
        if (!n) return;
        if (ratio === 1) {
          for (let i = 0; i < n; i++) emit(block[i]);
          return;
        }
        while (pos < n - 1) {
          const i = Math.floor(pos);
          const frac = pos - i;
          const s0 = i < 0 ? prev : block[i];
          const s1 = block[i + 1];
          emit(s0 + (s1 - s0) * frac);
          pos += ratio;
        }
        pos -= n;
        prev = block[n - 1];
      },
      reset() { filled = 0; pos = 0; prev = 0; }
    };
  }

  // ---------------------------------------------------------------------------
  // Voice activity detectors. Both expose process(frame) -> probability in
  // [0, 1] (a Promise for Silero, a plain number for the energy detector),
  // reset() and a name.

  // Energy detector: RMS of the frame against a slowly adapting noise floor.
  // Roughly 6 dB over the floor starts to count as speech, 15 dB is certain.
  function createEnergyVad(opts = {}) {
    const minRms = opts.minRms || 0.004;     // below this is digital silence
    const riseRate = opts.riseRate || 0.004; // how fast the floor follows a louder room
    let floor = null;
    return {
      name: 'energy',
      process(frame) {
        let sum = 0;
        for (let i = 0; i < frame.length; i++) sum += frame[i] * frame[i];
        const rms = Math.sqrt(sum / (frame.length || 1));
        if (floor === null) floor = Math.max(rms, minRms);
        else if (rms < floor) floor = floor + (rms - floor) * 0.3;
        else floor = floor + (rms - floor) * riseRate;
        floor = Math.max(floor, minRms);
        if (rms < minRms) return 0;
        const snr = rms / floor;
        // 2x (6 dB) -> 0, 5.6x (15 dB) -> 1
        return Math.min(1, Math.max(0, (snr - 2) / 3.6));
      },
      reset() { floor = null; },
      get noiseFloor() { return floor; }
    };
  }

  // Silero VAD (v5 ONNX graph) on onnxruntime-web. `ort` is the runtime's
  // global; the model and the runtime's wasm are served from this app.
  // Rejects when anything is missing, so loadVad can fall back.
  async function createSileroVad(ort, opts = {}) {
    if (!ort || !ort.InferenceSession || !ort.Tensor) throw new Error('onnxruntime-web is not available');
    const modelUrl = opts.modelUrl || '/voice/silero_vad_v5.onnx';
    const CONTEXT = 64;
    const session = await ort.InferenceSession.create(modelUrl, { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
    const sr = new ort.Tensor('int64', BigInt64Array.from([BigInt(DEFAULTS.sampleRate)]), []);
    let state = new ort.Tensor('float32', new Float32Array(2 * 128), [2, 1, 128]);
    let context = new Float32Array(CONTEXT);
    return {
      name: 'silero',
      async process(frame) {
        const input = new Float32Array(CONTEXT + frame.length);
        input.set(context, 0);
        input.set(frame, CONTEXT);
        context = frame.slice(-CONTEXT);
        const out = await session.run({ input: new ort.Tensor('float32', input, [1, input.length]), state, sr });
        if (!out.stateN || !out.output || !out.output.data) throw new Error('Silero VAD returned no output');
        state = out.stateN;
        const p = Number(out.output.data[0]);
        return Number.isFinite(p) ? Math.min(1, Math.max(0, p)) : 0;
      },
      reset() {
        state = new ort.Tensor('float32', new Float32Array(2 * 128), [2, 1, 128]);
        context = new Float32Array(CONTEXT);
      },
      async release() { try { await session.release(); } catch (e) { /* already gone */ } }
    };
  }

  // Silero when it loads, the energy detector otherwise. `loadRuntime`
  // resolves to the onnxruntime-web global (or rejects). onFallback(error)
  // is told why Silero was skipped.
  async function loadVad({ loadRuntime, modelUrl, onFallback, timeoutMs = 15000 } = {}) {
    try {
      if (typeof loadRuntime !== 'function') throw new Error('no runtime loader');
      let timer;
      const timeout = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('VAD load timed out')), timeoutMs); });
      try {
        const ort = await Promise.race([loadRuntime(), timeout]);
        const vad = await Promise.race([createSileroVad(ort, { modelUrl }), timeout]);
        return vad;
      } finally {
        clearTimeout(timer);
      }
    } catch (err) {
      if (typeof onFallback === 'function') onFallback(err);
      return createEnergyVad();
    }
  }

  // ---------------------------------------------------------------------------
  // Turn tracker: speech probabilities in, turn events out. Time comes from
  // the caller (ms), so the tests can run it without waiting.

  function createTurnTracker(opts = {}) {
    const o = Object.assign({}, DEFAULTS, opts);
    let speaking = false;        // the current frame run counts as speech
    let speechStartedAt = null;  // start of the current speech run
    let lastSpeechAt = null;     // last frame that counted as speech
    let inTurn = false;          // the operator's turn is open
    let turnStartedAt = null;
    let lastActivityAt = null;   // speech of any kind, for auto-off
    let bargeStartedAt = null;   // start of the sustained run during playback
    let bargeLastAt = null;

    function update({ prob, playing, now }) {
      const events = [];
      if (lastActivityAt === null) lastActivityAt = now;
      const p = Number(prob) || 0;

      // Barge-in: while PG1 talks, only a sustained, confident run counts.
      if (playing && !inTurn) {
        if (p >= o.bargeInThreshold) {
          if (bargeStartedAt === null || now - bargeLastAt > o.bargeInGapMs) bargeStartedAt = now;
          bargeLastAt = now;
          lastActivityAt = now;
          if (now - bargeStartedAt >= o.bargeInSustainMs) {
            events.push('barge_in');
            inTurn = true;
            turnStartedAt = bargeStartedAt;
            speaking = true;
            speechStartedAt = bargeStartedAt;
            lastSpeechAt = now;
            bargeStartedAt = bargeLastAt = null;
          }
        } else if (bargeStartedAt !== null && now - bargeLastAt > o.bargeInGapMs) {
          bargeStartedAt = bargeLastAt = null;
        }
        speaking = false;
        return events;
      }
      bargeStartedAt = bargeLastAt = null;

      const threshold = speaking ? o.releaseThreshold : o.speechThreshold;
      if (p >= threshold) {
        if (!speaking) { speaking = true; speechStartedAt = now; }
        lastSpeechAt = now;
        lastActivityAt = now;
        if (!inTurn && now - speechStartedAt >= o.minTurnSpeechMs) {
          inTurn = true;
          turnStartedAt = speechStartedAt;
          events.push('turn_start');
        }
      } else {
        speaking = false;
      }

      if (inTurn && lastSpeechAt !== null && now - lastSpeechAt >= o.endOfTurnSilenceMs) {
        inTurn = false;
        speaking = false;
        events.push('turn_end');
      }
      return events;
    }

    return {
      update,
      // Evidence of speech from outside (the recogniser produced text).
      // It opens a turn the detector missed; it never extends one that is
      // open, so the recogniser's own lag does not push the 800 ms out.
      noteSpeech(now) {
        lastActivityAt = now;
        if (inTurn) return [];
        lastSpeechAt = now;
        inTurn = true;
        turnStartedAt = now;
        return ['turn_start'];
      },
      // Ends an open turn without waiting for silence.
      endTurn() { const was = inTurn; inTurn = false; speaking = false; return was; },
      idleMs(now) { return lastActivityAt === null ? 0 : now - lastActivityAt; },
      // How long the operator has been silent inside an open turn (null when
      // no turn is open or speech is still coming): the countdown to the send.
      silenceMs(now) { return inTurn && !speaking && lastSpeechAt !== null ? Math.max(0, now - lastSpeechAt) : null; },
      // Settings that change while running (the end-of-turn window).
      configure(partial) { Object.assign(o, partial || {}); },
      reset(now) {
        speaking = false; speechStartedAt = null; lastSpeechAt = null; inTurn = false; turnStartedAt = null;
        bargeStartedAt = bargeLastAt = null;
        lastActivityAt = typeof now === 'number' ? now : null;
      },
      get inTurn() { return inTurn; },
      get speaking() { return speaking; },
      get turnStartedAt() { return turnStartedAt; }
    };
  }

  // ---------------------------------------------------------------------------
  // PG1's own voice. A phone's speaker plays him straight into its own
  // microphone, and echo cancellation leaves enough of it that the detector
  // hears a clear voice: his. He used to stop himself with it. The gate knows
  // how loud he is at each moment (outputLevel) and learns how much of that
  // comes back in; only a voice clearly louder than his own echo, or one heard
  // while he is silent, goes through. Before he is stopped he is turned down
  // for a moment (see bargeIn): an echo drops with him, a person does not.
  const ECHO = Object.freeze({ quiet: 0.004, windowMs: 450, learnMs: 700, over: 1.8, duck: 0.25, probeMs: 320, settleMs: 140, keep: 0.6, maxFalse: 3 });
  function rmsOf(frame) { let sum = 0; for (let i = 0; i < frame.length; i++) sum += frame[i] * frame[i]; return Math.sqrt(sum / (frame.length || 1)); }
  function createEchoGate(opts = {}) {
    const o = Object.assign({}, ECHO, opts);
    let out = []; let gain = 0; let heardMs = 0; let lastAt = null; let probe = null; let falseAlarms = 0;
    const gate = {
      // A new reply starts: what was learned about the room is kept.
      begin() { out = []; heardMs = 0; lastAt = null; probe = null; falseAlarms = 0; },
      // level: how loud PG1 is now (0 to 1), or null when it cannot be known.
      filter({ prob, mic, level, now }) {
        if (level === null || level === undefined) return falseAlarms >= o.maxFalse ? 0 : prob;
        out.push([now, level]); while (out.length && now - out[0][0] > o.windowMs) out.shift();
        const loud = out.reduce((m, x) => Math.max(m, x[1]), 0);
        const dt = lastAt === null ? 0 : Math.min(100, now - lastAt); lastAt = now;
        if (loud < o.quiet) return prob;             // he is silent: any voice is the operator's
        if (falseAlarms >= o.maxFalse) return 0;     // this room fools it: tap to stop him instead
        const ratio = mic / loud; heardMs += dt;
        if (heardMs < o.learnMs) { gain = Math.max(gain, ratio); return 0; }
        if (ratio > gain * o.over) return prob;
        gain += (ratio - gain) * (ratio > gain ? 0.2 : 0.01);
        return 0;
      },
      // The test before an interruption: he is turned down, and what is still
      // as loud as before is a person. verdict() is null until it is known.
      startProbe(now, before) { probe = { at: now, before, sum: 0, n: 0 }; },
      get probing() { return !!probe; },
      verdict({ mic, prob, now }) {
        if (!probe) return null;
        if (now - probe.at >= o.settleMs) { probe.sum += prob >= 0.35 ? mic : 0; probe.n++; }
        if (now - probe.at < o.probeMs) return null;
        const person = probe.n > 0 && probe.sum / probe.n >= probe.before * o.keep; const before = probe.before; probe = null;
        if (!person) { falseAlarms++; const loud = out.reduce((m, x) => Math.max(m, x[1]), 0); if (loud >= o.quiet) gain = Math.max(gain, before / loud); }
        return person ? 'person' : 'echo';
      },
      cancel() { probe = null; },
      get falseAlarms() { return falseAlarms; },
      get gain() { return gain; }
    };
    return gate;
  }

  // ---------------------------------------------------------------------------
  // Transcript hygiene.

  // "Hey PG1" comes back from the recogniser as "April", "a PG one", "PG
  // one" and friends. Only the start of an utterance is touched, so a
  // sentence about the month of April is left alone.
  const WAKE_RE = /^(\s*)((?:(?:hey|hi|hello|ok|okay|yo)[,\s]+)?)(april|a\s*p\.?\s*g\.?\s*(?:one|1|won)|p\.?\s*g\.?\s*(?:one|1|won)|peachy\s*(?:one|1)|pee\s*gee\s*(?:one|1|won)|pg1)(?=$|[\s,.!?:;])/i;
  function normaliseWakeWord(text) {
    if (typeof text !== 'string') return '';
    return text.replace(WAKE_RE, (m, lead, greeting) => `${lead}${greeting}PG1`);
  }

  function echoTokens(text) {
    return String(text || '').toLowerCase().replace(/[^\p{L}\p{N}\s']/gu, ' ').split(/\s+/).filter(Boolean);
  }

  // How much of `transcript` is found, in order, in `spoken`: the share of
  // its words that match along the best common subsequence. 1 means every
  // word of the transcript appears in that order in what was spoken.
  function echoSimilarity(transcript, spoken) {
    const a = echoTokens(transcript);
    const b = echoTokens(spoken);
    if (!a.length || !b.length) return 0;
    // Longest common subsequence over words (small inputs, O(n*m)).
    let prevRow = new Uint16Array(b.length + 1);
    for (let i = 1; i <= a.length; i++) {
      const row = new Uint16Array(b.length + 1);
      for (let j = 1; j <= b.length; j++) {
        row[j] = a[i - 1] === b[j - 1] ? prevRow[j - 1] + 1 : Math.max(prevRow[j], row[j - 1]);
      }
      prevRow = row;
    }
    return prevRow[b.length] / a.length;
  }

  // True when the transcript is (part of) something PG1 just said. One- or
  // two-word transcripts ("yes", "stop") only count as echo when they are
  // the whole of a spoken text, so short real answers still get through.
  function isEchoOfSpoken(transcript, spokenTexts, opts = {}) {
    const threshold = opts.threshold || DEFAULTS.echoThreshold;
    const words = echoTokens(transcript);
    if (!words.length) return false;
    const list = Array.isArray(spokenTexts) ? spokenTexts : [spokenTexts];
    for (const spoken of list) {
      if (!spoken) continue;
      if (words.length <= 2) {
        if (echoTokens(spoken).join(' ') === words.join(' ')) return true;
        continue;
      }
      if (echoSimilarity(transcript, spoken) >= threshold) return true;
    }
    return false;
  }

  // The last few things PG1 said out loud, for the echo guard.
  function createSpokenLog(max = 4) {
    const texts = [];
    return {
      add(text) {
        const t = typeof text === 'string' ? text.trim() : '';
        if (!t) return;
        if (texts[texts.length - 1] === t) return;
        texts.push(t);
        while (texts.length > max) texts.shift();
      },
      get texts() { return texts.slice(); },
      clear() { texts.length = 0; }
    };
  }

  // VOICE LOG: the last `max` conversation-mode events, in memory only (never
  // stored, gone with the page). Each entry is a diagnostics snapshot with
  // the event name and a clock reading. Consecutive repeats of the same
  // event with nothing else changed are kept once. The page offers "Copy
  // voice log" and "Send to PG1" over formatVoiceLog().
  const EVENT_LOG_MAX = 200;
  const EVENT_LOG_FIELDS = ['event', 'session', 'state', 'mode', 'recogniser', 'lastError', 'status', 'micOpen', 'raw', 'final', 'resultIndex', 'confidence', 'text', 'turn'];
  function createEventLog(max = EVENT_LOG_MAX, now = () => Date.now()) {
    const entries = [];
    return {
      add(entry) {
        if (!entry || typeof entry !== 'object' || !entry.event) return;
        const last = entries[entries.length - 1];
        if (last && EVENT_LOG_FIELDS.every((k) => last[k] === entry[k])) return;
        entries.push(Object.assign({ at: now() }, entry));
        while (entries.length > max) entries.shift();
      },
      get entries() { return entries.slice(); },
      get size() { return entries.length; },
      clear() { entries.length = 0; }
    };
  }

  // One line per entry, oldest first, the last `limit` entries only:
  //   12:03:45.120 result | listening | shared mic | rec running | err none | s2 | final #0 0.92 | heard "what is the" | turn "what is the"
  // Times are UTC clock times (HH:MM:SS.mmm) so a log from a phone and a
  // server trace line up. "s2" is the recogniser session the event belongs
  // to (sessions restart after each turn, and at a pause mid-sentence). A
  // result line adds whether it was final, its result index and the
  // confidence of the alternative used, what was heard (the recogniser's
  // result as it came) and the turn as it stood after merging it, 40
  // characters each, so a revision, a split or a stale repeat can be read
  // off the log.
  function formatVoiceLog(entries, { limit = 30 } = {}) {
    const list = Array.isArray(entries) ? entries.slice(-Math.max(0, limit)) : [];
    const clip = (v) => String(v).slice(0, 40);
    return list.map((e) => {
      const d = new Date(typeof e.at === 'number' ? e.at : 0);
      const time = isNaN(d.getTime()) ? '--:--:--.---' : d.toISOString().slice(11, 23);
      const parts = [
        time + ' ' + String(e.event || '-'),
        String(e.state || '-'),
        (e.mode || '-') + ' mic',
        'rec ' + (e.recogniser || '-'),
        'err ' + (e.lastError || 'none')
      ];
      if (typeof e.session === 'number') parts.push('s' + e.session);
      if (typeof e.final === 'boolean') {
        let r = e.final ? 'final' : 'interim';
        if (typeof e.resultIndex === 'number') r += ' #' + e.resultIndex;
        if (typeof e.confidence === 'number') r += ' ' + e.confidence.toFixed(2);
        parts.push(r);
      }
      if (e.status) parts.push('status "' + String(e.status).slice(0, 60) + '"');
      if (e.raw) parts.push('heard "' + clip(e.raw) + '"');
      if (e.text && e.text !== e.raw) parts.push('text "' + clip(e.text) + '"');
      if (e.turn) parts.push('turn "' + clip(e.turn) + '"');
      return parts.join(' | ');
    }).join('\n');
  }

  // The turn's transcript. Android Chrome re-sends the whole phrase heard so
  // far on every update, as interims and then as finals ("what's", "what's
  // in", "what's in my error log"), and revises words it has already
  // delivered ("whats in" becomes "what's in my error log", "check my wallet"
  // becomes "check my wallet age"), so appending each result stacked them.
  // Phrases are compared word by word, with case, punctuation and
  // apostrophes removed ("what's" and "whats" are one word):
  //
  //   - a result whose opening words substantially overlap a phrase (at
  //     least REVISION_OVERLAP of the shorter one's words, in order), that is
  //     a small edit away from it, or that contains the whole phrase anywhere
  //     is a revision of it: with as many words or more it replaces the
  //     phrase; with fewer it is an older guess and is dropped;
  //   - a repeat, or a part, of what is already there is dropped;
  //   - anything else is a new phrase.
  const REVISION_OVERLAP = 0.6;

  // The words of a phrase, lower case, letters and digits only.
  function phraseWords(text) {
    return String(text || '').toLowerCase().split(/\s+/).map((w) => w.replace(/[^\p{L}\p{N}]/gu, '')).filter(Boolean);
  }
  function phraseKey(text) {
    return phraseWords(text).join(' ');
  }
  // True when the words of `needle` appear in `hay`, in order and unbroken.
  function containsWords(hay, needle) {
    if (!needle.length || needle.length > hay.length) return false;
    for (let i = 0; i + needle.length <= hay.length; i++) {
      let j = 0;
      while (j < needle.length && hay[i + j] === needle[j]) j++;
      if (j === needle.length) return true;
    }
    return false;
  }
  // Longest common subsequence of two word lists (small inputs, O(n*m)).
  function lcsWords(a, b) {
    let prevRow = new Uint16Array(b.length + 1);
    for (let i = 1; i <= a.length; i++) {
      const row = new Uint16Array(b.length + 1);
      for (let j = 1; j <= b.length; j++) {
        row[j] = a[i - 1] === b[j - 1] ? prevRow[j - 1] + 1 : Math.max(prevRow[j], row[j - 1]);
      }
      prevRow = row;
    }
    return prevRow[b.length];
  }
  // Levenshtein distance between two strings, in characters.
  function editDistance(a, b) {
    if (a === b) return 0;
    if (!a.length) return b.length;
    if (!b.length) return a.length;
    let prev = new Uint16Array(b.length + 1);
    for (let j = 0; j <= b.length; j++) prev[j] = j;
    for (let i = 1; i <= a.length; i++) {
      const row = new Uint16Array(b.length + 1);
      row[0] = i;
      for (let j = 1; j <= b.length; j++) {
        row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      }
      prev = row;
    }
    return prev[b.length];
  }
  // True when `a` is `b`, or `b` begins with `a` at a word boundary.
  function isPhrasePrefix(a, b) {
    const wa = phraseWords(a);
    if (!wa.length) return false;
    const wb = phraseWords(b);
    return wa.length <= wb.length && wa.every((w, i) => w === wb[i]);
  }
  // True when `text` is a repeat of `phrase`, or a part of it (its words
  // appear in the phrase in order and unbroken).
  function isPhraseContained(text, phrase) {
    const wt = phraseWords(text);
    return wt.length > 0 && containsWords(phraseWords(phrase), wt);
  }
  // True when one of the two is a revision of the other: the shorter one's
  // words appear whole somewhere in the longer one, or at least
  // REVISION_OVERLAP of them are found, in order, among the longer one's
  // opening words, or the two openings are a small edit apart ("what" and
  // "what's", "log" and "logs").
  function isPhraseRevision(a, b) {
    const wa = phraseWords(a);
    const wb = phraseWords(b);
    if (!wa.length || !wb.length) return false;
    const [shorter, longer] = wa.length <= wb.length ? [wa, wb] : [wb, wa];
    if (containsWords(longer, shorter)) return true;
    const head = longer.slice(0, shorter.length);
    if (lcsWords(shorter, head) / shorter.length >= REVISION_OVERLAP) return true;
    const sk = shorter.join(' ');
    return editDistance(sk, head.join(' ')) <= Math.max(2, Math.floor(sk.length * 0.2));
  }
  // The phrases of a turn with `text` merged in (a new array).
  function mergePhrase(phrases, text) {
    const list = Array.isArray(phrases) ? phrases : [];
    const t = String(text || '').replace(/\s+/g, ' ').trim();
    const wt = phraseWords(t);
    if (!wt.length) return list.slice();
    if (!list.length) return [t];
    const last = list[list.length - 1];
    const whole = list.join(' ');
    // A repeat, or a part, of the latest phrase or of the whole turn: dropped.
    if (isPhraseContained(t, last) || (list.length > 1 && isPhraseContained(t, whole))) return list.slice();
    // The whole turn so far, re-sent revised or with more words: that is the turn now.
    if (list.length > 1 && wt.length >= phraseWords(whole).length && isPhraseRevision(whole, t)) return [t];
    // A revision of the latest phrase: the newer version replaces it, unless
    // it has fewer words, which makes it an older guess.
    if (isPhraseRevision(last, t)) return wt.length < phraseWords(last).length ? list.slice() : list.slice(0, -1).concat(t);
    return list.concat(t);
  }

  // The transcript to take from one SpeechRecognitionResult: of its
  // alternatives (the recogniser is asked for maxAlternatives), the one with
  // the highest confidence that has words in it and is not a repeat of a
  // better-placed alternative. Interim results carry no confidence; the
  // recogniser's own order decides then. Works on a plain array-like too
  // (the tests' fakes have no length).
  function pickAlternative(result) {
    if (!result) return null;
    const n = typeof result.length === 'number' ? result.length : (result[0] ? 1 : 0);
    const alts = [];
    for (let i = 0; i < n; i++) {
      const alt = result[i];
      const text = alt && typeof alt.transcript === 'string' ? alt.transcript.replace(/\s+/g, ' ').trim() : '';
      if (!phraseKey(text)) continue;
      const c = alt && typeof alt.confidence === 'number' && Number.isFinite(alt.confidence) ? alt.confidence : 0;
      alts.push({ text, confidence: c, index: i });
    }
    alts.sort((x, y) => y.confidence - x.confidence || x.index - y.index);
    const seen = new Set();
    for (const a of alts) {
      const key = phraseKey(a.text);
      if (seen.has(key)) continue;
      seen.add(key);
      return { text: a.text, confidence: a.confidence, index: a.index, alternatives: alts.length };
    }
    return null;
  }

  // "send" or "over" at the end of what was said sends the turn at once; the
  // word itself is not part of the message, nor is the comma or full stop
  // around it. Only the end of a final result counts: an interim "over" may
  // still be "over there".
  const SEND_KEYWORD_RE = /(?:^|[\s,;:.!?]+)(?:send|over)[\s.!?]*$/i;
  function stripSendKeyword(text) {
    const t = String(text || '').replace(/\s+/g, ' ').trim();
    const m = t.match(SEND_KEYWORD_RE);
    if (!m) return { text: t, send: false };
    return { text: t.slice(0, m.index).trim(), send: true };
  }

  // One turn's finals and its live preview. The preview is replaced on every
  // update and never joins the finals; `text` is what the operator has said
  // so far (finals, then whatever the preview adds beyond them).
  function createTranscriptBuffer() {
    let finals = [];
    let interims = [];
    return {
      addFinal(text) { finals = mergePhrase(finals, text); },
      setInterim(texts) {
        interims = [];
        for (const t of [].concat(texts === undefined ? [] : texts)) interims = mergePhrase(interims, t);
      },
      // The session is over: whatever the preview still adds beyond the
      // finals will never be finalised, so it is kept as said.
      settle() {
        for (const t of interims) finals = mergePhrase(finals, t);
        interims = [];
      },
      get finalText() { return finals.join(' '); },
      get interimText() { return interims.join(' '); },
      get text() {
        let all = finals;
        for (const t of interims) all = mergePhrase(all, t);
        return all.join(' ');
      },
      clear() { finals = []; interims = []; }
    };
  }

  // ---------------------------------------------------------------------------
  // The conversation itself: ties mic, VAD, recogniser and chat together.
  //
  // deps (all injectable, see index.html for the real ones):
  //   now()                      ms clock
  //   setTimeout/clearTimeout
  //   openMic()                  -> Promise<{ onFrame(cb), close() }>  frames at 16 kHz
  //   loadVad()                  -> Promise<vad>
  //   createRecognition()        -> SpeechRecognition-like object or null
  //   isPlaying()                PG1's voice is coming out of the speaker
  //   outputLevel()              how loud PG1 is right now, 0 to 1 (optional; null: unknown)
  //   duck(on)                   turn PG1 down for a moment, or back up (optional)
  //   isBusy()                   a reply is still being fetched
  //   stopPlayback()             silence PG1 now
  //   abortRequests()            abort the reply being fetched
  //   send(text)                 submit the operator's message
  //   spokenLog                  createSpokenLog() shared with the page
  //   onState(state, detail)     'listening' | 'thinking' | 'speaking' | 'off'
  //   onTranscript(text)         live (interim) text for the indicator
  //   onError(message)           something went wrong (a toast)
  //   onStatus(text)             a persistent problem, '' when it clears (a status line)
  //   onDiagnostics(snapshot)    live readout for the operator's diagnostics line
  //                              (raw: the recogniser's last result as it came;
  //                              interim: the cleaned transcript of the turn)
  //   onCountdown(ms)            the turn will be sent in `ms` unless more speech
  //                              comes; 0 when that no longer holds (the indicator's
  //                              countdown)
  //   language                   BCP 47 tag for the recogniser, or a function
  //                              returning one; read at every session start
  //
  // opts: any DEFAULTS key; micMode picks the starting mode. configure()
  // changes endOfTurnMs and language while running.

  function createConversation(deps, opts = {}) {
    const o = Object.assign({}, DEFAULTS, opts);
    const now = deps.now || (() => Date.now());
    const setT = deps.setTimeout || setTimeout;
    const clearT = deps.clearTimeout || clearTimeout;
    const tracker = createTurnTracker(Object.assign({}, o, o.endOfTurnOverrideMs > 0 ? { endOfTurnSilenceMs: o.endOfTurnOverrideMs } : {}));
    const spokenLog = deps.spokenLog || createSpokenLog();
    const eventLog = deps.eventLog || createEventLog(EVENT_LOG_MAX, now);

    let on = false;
    let starting = false;
    let state = 'off';
    let micMode = o.micMode === 'exclusive' ? 'exclusive' : 'shared';
    let mic = null;
    let micOpening = null;          // the openMic() promise while one is in flight
    let vad = null;
    let recognition = null;
    let recognitionWanted = false;  // restart it when it ends on its own
    let recognitionRunning = false;
    const turn = createTranscriptBuffer();   // this turn's finals and live preview
    let lastRaw = '';               // the recogniser's last result, as delivered
    let sentText = '';              // the turn last sent, as the recogniser gave it
    let sentAt = null;              // ...and when, for the stale-result guard
    let flushing = null;            // { timer, resolve } while a turn is finalised
    let processing = false;         // a VAD frame is being scored
    let queuedFrame = null;
    let stopReason = null;
    let wasPlaying = false;
    let restartTimer = null;
    let tickTimer = null;
    let turnTimer = null;           // exclusive mode: end of turn by result timing
    let watchingPlayback = false;   // exclusive mode: mic open for barge-in
    const echo = deps.outputLevel ? createEchoGate(o.echo) : null; // PG1's own voice in the mic
    let micLevel = 0; let gateOpen = false;
    let countdownMs = 0;            // what the page was last told about the send countdown
    let sessionNo = 0;              // recogniser sessions started in this conversation
    let languageOverride = null;    // configure({ language }) over deps.language

    // Recogniser health, for the restart backoff and the status line.
    let sessionStartedAt = null;
    let sessionResults = 0;         // results in the current session
    let sessionError = null;        // error code of the current session
    let failStreak = 0;             // sessions in a row that ended badly
    let noSpeechStreak = 0;
    let audioCaptureStreak = 0;
    let emptyTurns = 0;             // detector turns the recogniser heard nothing of
    let statusText = '';
    let fatalStatus = '';           // why the mode stopped, kept on the line after it
    let toasted = Object.create(null);

    // Diagnostics.
    let lastEvent = '';
    let lastError = '';
    let vadLevel = 0;
    let lastDiagAt = 0;

    const exclusive = () => micMode === 'exclusive';
    const setState = (next, detail) => {
      if (next === state && !detail) return;
      state = next;
      if (deps.onState) deps.onState(next, detail || '');
      emitDiag();
      // Only a short detail word goes in the log ("started", "tap"); the
      // text of a turn is never an event name.
      logEvent('state:' + next + (detail && /^[\w-]{1,24}$/.test(detail) ? '/' + detail : ''));
    };
    const fail = (msg) => { if (deps.onError) deps.onError(msg); };
    // A toast once per conversation per subject; the status line carries it on.
    const failOnce = (key, msg) => { if (toasted[key]) return; toasted[key] = true; fail(msg); };
    const setStatus = (text) => {
      const t = text || '';
      if (t === statusText) return;
      statusText = t;
      if (deps.onStatus) deps.onStatus(t);
      emitDiag();
      logEvent(t ? 'status' : 'status:cleared');
    };

    const endOfTurnMs = () => (o.endOfTurnOverrideMs > 0 ? o.endOfTurnOverrideMs : (exclusive() ? o.exclusiveEndOfTurnSilenceMs : o.endOfTurnSilenceMs));
    const resolveLanguage = () => {
      const l = languageOverride !== null ? languageOverride : (typeof deps.language === 'function' ? deps.language() : deps.language);
      return typeof l === 'string' ? l.trim() : '';
    };
    function snapshot() {
      return {
        mode: micMode,
        state,
        session: sessionNo,
        endOfTurnMs: endOfTurnMs(),
        recogniser: recognitionRunning ? 'running' : (restartTimer ? 'restarting' : 'stopped'),
        lastEvent,
        lastError,
        raw: lastRaw.slice(0, 40),
        interim: turn.text.slice(0, 40),
        vadLevel: Math.round(vadLevel * 100) / 100,
        micOpen: !!mic,
        watchingPlayback,
        failStreak,
        status: statusText
      };
    }
    function emitDiag(event, extra) {
      if (event) lastEvent = event;
      if (deps.onDiagnostics) deps.onDiagnostics(snapshot());
      if (event) logEvent(event, extra);
    }
    // The voice log keeps the snapshot as it was at the event, with the
    // session number; a result adds final, resultIndex, confidence, text and
    // the turn after it (see formatVoiceLog).
    function logEvent(event, extra) {
      const snap = snapshot();
      eventLog.add(Object.assign({ event, session: sessionNo, state: snap.state, mode: snap.mode, recogniser: snap.recogniser, lastError: snap.lastError, status: snap.status, micOpen: snap.micOpen, raw: snap.raw }, extra || {}));
    }
    // The indicator's countdown: told the window whenever it (re)starts,
    // and 0 once when it stops.
    function setCountdown(ms) {
      const next = ms > 0 ? ms : 0;
      if (!next && !countdownMs) return;
      countdownMs = next;
      if (deps.onCountdown) deps.onCountdown(next);
    }

    function syncState() {
      if (!on) return;
      if (deps.isPlaying && deps.isPlaying()) setState('speaking');
      else if (deps.isBusy && deps.isBusy()) setState('thinking');
      else setState('listening');
    }

    // --- recogniser -------------------------------------------------------

    function clearTranscript() { turn.clear(); lastRaw = ''; if (deps.onTranscript) deps.onTranscript(''); }
    function bufferedText() { return turn.text; }
    // Just after a send, the recogniser (Android, after its restart) can hand
    // back the turn it already delivered, whole or in part, or with a word
    // respelt. That is not the next turn. A result with more words in it is
    // the operator talking again and goes through whole.
    function isStaleResult(text) {
      if (sentAt === null || now() - sentAt >= o.staleResultMs || !sentText) return false;
      if (isPhraseContained(text, sentText)) return true;
      const wt = phraseWords(text);
      const ws = phraseWords(sentText);
      if (wt.length !== ws.length) return false;
      const a = wt.join(' ');
      return editDistance(a, ws.join(' ')) <= Math.max(2, Math.floor(a.length * 0.1));
    }
    function clearTurnTimer() { if (turnTimer) { clearT(turnTimer); turnTimer = null; } setCountdown(0); }

    function startRecognition() {
      if (!on || !recognition || recognitionRunning) return;
      if (exclusive() && watchingPlayback) return;   // PG1 is talking: the mic is ours
      recognitionWanted = true;
      // The transcript is not touched here: a session that restarts inside
      // a turn (a pause mid-sentence, exclusive mode) keeps what was said.
      // The paths that mean a fresh turn clear it themselves.
      // Exclusive (Android): one utterance per session, restarted after
      // each, so the recogniser never has a phrase to re-send. Shared: the
      // session runs on and the detector ends the turn.
      recognition.continuous = !exclusive();
      // The speech language setting, read afresh for every session.
      const lang = resolveLanguage();
      if (lang) { try { recognition.lang = lang; } catch (e) { /* read-only on an odd implementation */ } }
      sessionStartedAt = now();
      sessionResults = 0;
      sessionError = null;
      try {
        recognition.start();
        recognitionRunning = true;
        sessionNo++;
        emitDiag('start');
      } catch (e) {
        // "already started" or a transient failure: try again shortly.
        recognitionRunning = false;
        lastError = 'start: ' + ((e && e.message) || 'failed');
        failStreak++;
        scheduleRecognitionRestart(restartDelay());
      }
    }

    // 100 ms after a healthy session or a first failure, then doubling to
    // the cap: 100, 100, 200, 400, ... 5000.
    function restartDelay() {
      if (failStreak <= 1) return o.restartMinMs;
      return Math.min(o.restartMaxMs, o.restartMinMs * Math.pow(2, failStreak - 1));
    }

    function scheduleRecognitionRestart(ms) {
      if (restartTimer) clearT(restartTimer);
      restartTimer = setT(() => { restartTimer = null; if (on && recognitionWanted && !recognitionRunning) startRecognition(); }, ms);
      emitDiag();
    }

    // Drop whatever the recogniser has heard so far and listen afresh.
    function restartRecognitionClean() {
      clearTranscript();
      clearTurnTimer();
      if (!recognition) return;
      recognitionWanted = on;
      if (recognitionRunning) {
        try { recognition.abort(); } catch (e) { /* not running */ }
        recognitionRunning = false;
      }
      if (on) scheduleRecognitionRestart(50);
    }

    // Stop the recogniser without restarting it (PG1 is about to talk).
    function pauseRecognition() {
      recognitionWanted = false;
      if (restartTimer) { clearT(restartTimer); restartTimer = null; }
      clearTurnTimer();
      clearTranscript();
      if (recognition && recognitionRunning) {
        try { recognition.abort(); } catch (e) { /* not running */ }
        recognitionRunning = false;
      }
      emitDiag('paused');
    }

    // The recogniser produced something: it is healthy, whatever came before.
    function noteHealthy() {
      failStreak = 0; noSpeechStreak = 0; audioCaptureStreak = 0; emptyTurns = 0;
      setStatus('');
    }

    // Evidence that the recogniser and our stream cannot share the mic.
    function switchToExclusive(reason) {
      if (exclusive()) return;
      micMode = 'exclusive';
      failStreak = 0;
      emptyTurns = 0;
      emitDiag('mic_contention:' + reason);
      closeMic();
      tracker.endTurn();
      clearTurnTimer();
      restartRecognitionClean();
    }

    // Exclusive mode: the turn ends one end-of-turn window (1.5 s unless
    // set otherwise) after the recogniser's latest result, its speechend or
    // the end of its session, with nothing new. While words are buffered
    // the page is shown the countdown.
    function armTurnTimer() {
      clearTurnTimer();
      const ms = endOfTurnMs();
      turnTimer = setT(() => {
        turnTimer = null;
        setCountdown(0);
        if (!on || !exclusive() || flushing || watchingPlayback) return;
        if (bufferedText()) finishTurn();
        else tracker.endTurn();
      }, ms);
      if (bufferedText()) setCountdown(ms);
    }

    function attachRecognition(r) {
      r.continuous = !exclusive();
      r.interimResults = true;
      // A few alternatives per result; pickAlternative takes the most confident.
      try { r.maxAlternatives = o.maxAlternatives; } catch (e) { /* fixed on an odd implementation */ }
      const lang = resolveLanguage();
      if (lang) { try { r.lang = lang; } catch (e) { /* read-only on an odd implementation */ } }
      // Chrome 139+ accepts phrase hints on the recogniser. Anything older
      // ignores them; normaliseWakeWord covers the gap either way.
      try {
        if (typeof root.SpeechRecognitionPhrase === 'function' && 'phrases' in r) {
          r.phrases = [new root.SpeechRecognitionPhrase('PG1', 5.0)];
        }
      } catch (e) { /* hints unsupported */ }
      r.onstart = () => emitDiag('started');
      r.onaudiostart = () => emitDiag('audiostart');
      r.onaudioend = () => emitDiag('audioend');
      r.onsoundstart = () => emitDiag('soundstart');
      r.onsoundend = () => emitDiag('soundend');
      r.onnomatch = () => emitDiag('nomatch');
      r.onspeechstart = () => {
        emitDiag('speechstart');
        if (!on || !recognitionRunning) return;
        if (exclusive() && !watchingPlayback) {
          // The operator is talking: hold the turn open until results stop.
          clearTurnTimer();
          tracker.noteSpeech(now());
        }
      };
      r.onspeechend = () => {
        emitDiag('speechend');
        if (!on || !recognitionRunning) return;
        if (exclusive() && !watchingPlayback && tracker.inTurn && !turnTimer) armTurnTimer();
      };
      r.onresult = (event) => {
        // Results after stop() (or from a session already abandoned) are stale.
        if (!on || !recognitionRunning) return;
        const results = (event && event.results) || [];
        const raw = [];
        const interims = [];
        const picked = [];
        let stale = 0;
        let sendNow = false;
        // Only the results this event is about: from resultIndex onward,
        // each reduced to its most confident alternative. A final goes into
        // the turn (the buffer merges revisions of a phrase into one); the
        // interims are this update's preview, replacing the last one. A
        // final ending in "send" or "over" sends the turn at once, without
        // the keyword.
        for (let i = (event && event.resultIndex) || 0; i < results.length; i++) {
          const res = results[i];
          const pick = pickAlternative(res);
          if (!pick) continue;
          const isFinal = !!(res && res.isFinal);
          const isStale = isStaleResult(pick.text);
          raw.push(pick.text);
          picked.push({ final: isFinal, resultIndex: i, confidence: pick.confidence, text: pick.text, stale: isStale });
          if (isStale) { stale++; continue; }
          if (isFinal) {
            const k = stripSendKeyword(pick.text);
            if (k.send) sendNow = true;
            if (k.text) turn.addFinal(k.text);
          } else interims.push(pick.text);
        }
        lastRaw = raw.join(' ');
        sessionResults++;
        noteHealthy();
        const allStale = raw.length > 0 && stale === raw.length;
        if (!allStale) turn.setInterim(interims);
        // One voice-log line per result, with the turn as it stands after
        // the event; the diagnostics line gets the event name.
        const turnNow = turn.text.slice(0, 40);
        for (const r of picked) logEvent(r.stale ? 'result:stale' : 'result', { final: r.final, resultIndex: r.resultIndex, confidence: r.confidence, text: r.text.slice(0, 40), turn: turnNow });
        lastEvent = allStale ? 'result:stale' : (stale ? 'result:partly-stale' : 'result');
        if (deps.onDiagnostics) deps.onDiagnostics(snapshot());
        if (allStale) return;
        // Anything heard while PG1 is talking and no barge-in has been
        // confirmed is the speaker, not the operator: it is dropped.
        if (deps.isPlaying && deps.isPlaying() && !tracker.inTurn) { turn.clear(); return; }
        if (deps.onTranscript) deps.onTranscript(bufferedText());
        if (exclusive()) {
          if (!bufferedText() || flushing) return;
          tracker.noteSpeech(now());
          // The keyword skips the wait; otherwise each result restarts the window.
          if (sendNow) finishTurn();
          else armTurnTimer();
          return;
        }
        if (turn.finalText && !flushing) {
          // The recogniser finalised something: that is speech too, even
          // if the detector missed it.
          tracker.noteSpeech(now());
        }
        if (sendNow && bufferedText() && !flushing) finishTurn();
      };
      r.onerror = (event) => {
        const code = (event && event.error) || 'unknown';
        sessionError = code;
        lastError = code;
        emitDiag('error:' + code);
        if (!on) return;
        if (code === 'not-allowed' || code === 'service-not-allowed') {
          fatalStatus = 'Microphone access was refused. Allow the microphone for this site and switch conversation mode on again.';
          fail('Microphone access was refused.');
          stop('error');
          return;
        }
        if (code === 'aborted') return;   // ours, or the page's; onend follows
        if (code === 'audio-capture') {
          audioCaptureStreak++;
          if (!exclusive() && mic) { switchToExclusive('audio-capture'); return; }
          if (audioCaptureStreak >= 2) setStatus('Speech recognition cannot reach the microphone. Retrying.');
          return;
        }
        if (code === 'no-speech') {
          noSpeechStreak++;
          const soon = sessionStartedAt !== null && now() - sessionStartedAt < o.contentionWindowMs;
          if (!exclusive() && mic && soon && sessionResults === 0) { switchToExclusive('no-speech'); return; }
          if (noSpeechStreak >= 3) setStatus('No speech heard. Check the microphone.');
          return;
        }
        if (code === 'network') {
          failOnce('network', 'Speech recognition needs a network connection.');
          setStatus('Speech recognition needs a network connection. Retrying.');
          return;
        }
        // language-not-supported, bad-grammar, phrases-not-supported, ...
        if (++failStreak >= 2) setStatus('Speech recognition error: ' + code + '. Retrying.');
      };
      r.onend = () => {
        recognitionRunning = false;
        emitDiag('end');
        if (flushing) { const f = flushing; flushing = null; clearT(f.timer); f.resolve(); return; }
        if (!on || !recognitionWanted) return;
        const code = sessionError;
        const lasted = sessionStartedAt === null ? 0 : now() - sessionStartedAt;
        const routine = code === null || code === 'no-speech' || code === 'aborted';
        if (sessionResults > 0 || (routine && lasted >= o.healthySessionMs)) {
          failStreak = 0;
          if (sessionResults > 0 && code === null) setStatus('');   // an error in this session keeps its line
        } else {
          failStreak++;
          if (routine && failStreak >= 4) setStatus('Speech recognition keeps stopping. Retrying.');
        }
        if (exclusive() && !watchingPlayback && bufferedText()) {
          // The session ended with the operator's words in it: Android ends
          // one after each final result, and at a pause mid-sentence. The
          // turn stays open: the end-of-turn window runs from here, the
          // recogniser restarts at once, and what the next session hears
          // inside the window joins this turn. The window sends the turn
          // whatever the restart does.
          turn.settle();
          armTurnTimer();
          scheduleRecognitionRestart(failStreak ? restartDelay() : 0);
          return;
        }
        if (exclusive()) tracker.endTurn();
        else if (!tracker.inTurn) clearTranscript();   // words with no turn behind them: noise
        scheduleRecognitionRestart(restartDelay());
      };
    }

    // Stop the recogniser so it flushes its final text, then resolve.
    function flushRecognition() {
      return new Promise((resolve) => {
        if (!recognition || !recognitionRunning) { resolve(); return; }
        const timer = setT(() => { if (flushing) { flushing = null; resolve(); } }, o.finalGraceMs);
        flushing = { timer, resolve };
        try { recognition.stop(); } catch (e) { flushing = null; clearT(timer); resolve(); }
      });
    }

    // --- turn handling ----------------------------------------------------

    async function finishTurn() {
      clearTurnTimer();
      const bufferedBefore = bufferedText();
      await flushRecognition();
      if (!on) return;
      tracker.endTurn();
      // The finals, then whatever the preview still adds beyond them; a
      // closing "send" or "over" is not part of the message.
      const heard = stripSendKeyword(turn.text || bufferedBefore).text;
      // The next turn starts empty: nothing heard from here on joins this one.
      turn.clear(); lastRaw = '';
      if (deps.onTranscript) deps.onTranscript('');
      let text = normaliseWakeWord(heard).trim();
      const echoed = text && isEchoOfSpoken(text, spokenLog.texts, { threshold: o.echoThreshold });
      if (echoed) text = '';
      if (text) {
        emptyTurns = 0;
        sentText = heard;
        sentAt = now();
        emitDiag('sent', { text: text.slice(0, 40) });
        if (deps.send) deps.send(text);
        setState('thinking', text);
      } else if (!exclusive() && !echoed) {
        // The detector heard a turn; the recogniser transcribed nothing.
        // Twice in a row, it is not getting the microphone.
        if (++emptyTurns >= o.emptyTurnsForContention) { switchToExclusive('empty-turn'); syncState(); return; }
      }
      syncState();
      scheduleRecognitionRestart(50);
    }

    // Someone seems to be talking over PG1. Where he can be turned down, he is,
    // for a third of a second, to tell a person from his own echo.
    function bargeIn() {
      if (echo && deps.duck) { deps.duck(true); echo.startProbe(now(), micLevel); emitDiag('listening_over'); return; }
      stopForOperator();
    }
    function stopForOperator() {
      if (deps.stopPlayback) deps.stopPlayback();
      if (deps.abortRequests) deps.abortRequests();
      emitDiag('barge_in');
      if (exclusive()) leavePlaybackWatch();
      else restartRecognitionClean();
      setState('listening', 'interrupted');
    }

    async function scoreFrame(frame) {
      if (!on || !vad) return;
      if (exclusive() && !watchingPlayback) return;   // a frame left over from a closed stream
      let prob = 0;
      try {
        prob = await vad.process(frame);
      } catch (e) {
        // A broken Silero session falls back to energy for the rest of the
        // conversation rather than going deaf.
        if (vad.name !== 'energy') { vad = createEnergyVad(); fail('Voice detection fell back to the basic detector.'); }
        return;
      }
      if (!on) return;
      const t = now();
      const playing = !!(deps.isPlaying && deps.isPlaying());
      if (echo && playing) {
        if (!wasPlaying || !gateOpen) { echo.begin(); gateOpen = true; }
        const mic1 = rmsOf(frame);
        if (echo.probing) {
          const v = echo.verdict({ mic: mic1, prob, now: t });
          if (v === null) return;
          if (deps.duck) deps.duck(false);
          if (v === 'person') { stopForOperator(); return; }
          emitDiag('echo'); tracker.endTurn(); return;
        }
        micLevel += (mic1 - micLevel) * 0.35;
        prob = echo.filter({ prob, mic: mic1, level: deps.outputLevel(), now: t });
      } else if (gateOpen) { gateOpen = false; if (echo && echo.probing) { echo.cancel(); if (deps.duck) deps.duck(false); } }
      vadLevel = prob;
      if (t - lastDiagAt >= 250) { lastDiagAt = t; emitDiag(); }
      if (!exclusive() && wasPlaying && !playing && !tracker.inTurn) {
        // PG1 just finished talking without being interrupted: forget
        // anything the recogniser picked up from the speaker.
        restartRecognitionClean();
      }
      wasPlaying = playing;
      const events = tracker.update({ prob, playing, now: t });
      for (const ev of events) {
        if (ev === 'barge_in') bargeIn();
        else if (ev === 'turn_end') finishTurn();
      }
      if (!exclusive() && !flushing) {
        // Shared: the detector's silence is the countdown to the send.
        const silence = tracker.silenceMs(t);
        if (silence === null || !bufferedText()) setCountdown(0);
        else if (!countdownMs) setCountdown(Math.max(1, endOfTurnMs() - silence));
      }
      if (tracker.idleMs(t) >= o.autoOffSilenceMs) { stop('silence'); return; }
      syncState();
    }

    function onFrame(frame) {
      if (!on) return;
      if (processing) { queuedFrame = frame; return; }
      processing = true;
      Promise.resolve(scoreFrame(frame)).catch(() => {}).then(() => {
        processing = false;
        if (queuedFrame) { const f = queuedFrame; queuedFrame = null; onFrame(f); }
      });
    }

    // --- the microphone stream --------------------------------------------

    async function openMic() {
      if (mic || micOpening) return micOpening || mic;
      micOpening = Promise.resolve().then(() => deps.openMic()).then((m) => {
        micOpening = null;
        if (!m) throw new Error('Microphone is not available.');
        if (!on || (exclusive() && !watchingPlayback)) { try { m.close(); } catch (e) { /* ignore */ } return null; }
        mic = m;
        mic.onFrame(onFrame);
        emitDiag('mic_open');
        return m;
      }, (err) => { micOpening = null; throw err; });
      return micOpening;
    }

    function closeMic() {
      queuedFrame = null;
      vadLevel = 0;
      if (!mic) return;
      const m = mic;
      mic = null;
      try { const p = m.close(); if (p && p.catch) p.catch(() => {}); } catch (e) { /* already closed */ }
      emitDiag('mic_closed');
    }

    // Exclusive mode: PG1 started talking. The recogniser stops (it would
    // only hear the speaker) and our stream opens so the detector can hear
    // the operator talk over it.
    function enterPlaybackWatch() {
      watchingPlayback = true;
      pauseRecognition();
      tracker.endTurn();
      wasPlaying = true;
      openMic().catch((err) => { lastError = 'mic: ' + ((err && err.message) || 'failed'); emitDiag('mic_failed'); });
    }

    // PG1 stopped (or was interrupted): back to the recogniser.
    function leavePlaybackWatch() {
      watchingPlayback = false;
      wasPlaying = false;
      if (echo && echo.probing) { echo.cancel(); if (deps.duck) deps.duck(false); }
      gateOpen = false;
      closeMic();
      tracker.endTurn();
      restartRecognitionClean();
    }

    // --- the clock --------------------------------------------------------

    function tick() {
      tickTimer = null;
      if (!on) return;
      const t = now();
      const playing = !!(deps.isPlaying && deps.isPlaying());
      if (exclusive()) {
        if (playing && !watchingPlayback) enterPlaybackWatch();
        else if (!playing && watchingPlayback) leavePlaybackWatch();
      }
      if (tracker.idleMs(t) >= o.autoOffSilenceMs) { stop('silence'); return; }
      syncState();
      tickTimer = setT(tick, o.pollMs);
    }

    // --- lifecycle --------------------------------------------------------

    async function start() {
      if (on || starting) return false;
      starting = true;
      stopReason = null;
      try {
        if (deps.createRecognition) recognition = deps.createRecognition();
        if (!recognition) throw new Error('Speech recognition is not available in this browser.');
        attachRecognition(recognition);
        vad = await deps.loadVad();
        on = true;
        toasted = Object.create(null);
        failStreak = noSpeechStreak = audioCaptureStreak = emptyTurns = 0;
        fatalStatus = '';
        setStatus('');
        lastEvent = ''; lastError = ''; vadLevel = 0;
        watchingPlayback = false;
        tracker.reset(now());
        wasPlaying = false;
        clearTranscript();
        if (!exclusive()) {
          // Shared: the stream stays open beside the recogniser.
          const m = await openMic();
          if (!m) throw new Error('Microphone is not available.');
        }
        startRecognition();
        tickTimer = setT(tick, o.pollMs);
        setState('listening', 'started');
        return true;
      } catch (err) {
        on = false;
        fail((err && err.message) || 'Conversation mode could not start.');
        await teardown();
        setState('off', 'error');
        return false;
      } finally {
        starting = false;
      }
    }

    async function teardown() {
      recognitionWanted = false;
      watchingPlayback = false;
      if (restartTimer) { clearT(restartTimer); restartTimer = null; }
      if (tickTimer) { clearT(tickTimer); tickTimer = null; }
      clearTurnTimer();
      setCountdown(0);
      if (flushing) { const f = flushing; flushing = null; clearT(f.timer); f.resolve(); }
      if (recognition) {
        try { recognition.abort(); } catch (e) { /* not running */ }
        recognition.onresult = recognition.onend = recognition.onerror = null;
        recognition.onstart = recognition.onspeechstart = recognition.onspeechend = null;
        recognition.onaudiostart = recognition.onaudioend = recognition.onsoundstart = recognition.onsoundend = recognition.onnomatch = null;
        recognition = null;
        recognitionRunning = false;
      }
      if (micOpening) { try { await micOpening; } catch (e) { /* never opened */ } }
      if (mic) { const m = mic; mic = null; try { await m.close(); } catch (e) { /* already closed */ } }
      if (vad && vad.release) { try { await vad.release(); } catch (e) { /* ignore */ } }
      vad = null;
      queuedFrame = null;
      turn.clear(); lastRaw = '';
      sentText = ''; sentAt = null;
      setStatus('');
    }

    // reason: 'tap' | 'silence' | 'hidden' | 'error' | 'dictation'
    async function stop(reason) {
      if (!on && !starting) return;
      on = false;
      stopReason = reason || 'tap';
      await teardown();
      if (deps.onTranscript) deps.onTranscript('');
      setState('off', stopReason);
      // The line outlives the indicator so the operator learns why it stopped.
      if (fatalStatus) setStatus(fatalStatus);
    }

    // Settings changed while running. endOfTurnMs: a number of ms, or null
    // for the defaults (1.5 s exclusive, 0.8 s shared); it applies from the
    // next silence. language: a BCP 47 tag, applied at the next recogniser
    // session (in shared mode, between turns, the session is restarted for it).
    function configure(partial) {
      const p = partial || {};
      if ('endOfTurnMs' in p) {
        const n = Number(p.endOfTurnMs);
        o.endOfTurnOverrideMs = Number.isFinite(n) && n > 0 ? n : null;
        tracker.configure({ endOfTurnSilenceMs: o.endOfTurnOverrideMs || o.endOfTurnSilenceMs });
        emitDiag();
      }
      if ('language' in p) {
        languageOverride = typeof p.language === 'string' && p.language.trim() ? p.language.trim() : null;
        const lang = resolveLanguage();
        if (recognition && lang && recognition.lang !== lang) {
          try { recognition.lang = lang; } catch (e) { /* read-only */ }
          if (on && recognitionRunning && !exclusive() && !tracker.inTurn && !flushing && !bufferedText()) restartRecognitionClean();
        }
      }
    }

    return {
      start,
      stop,
      configure,
      get on() { return on; },
      get state() { return state; },
      get session() { return sessionNo; },
      get endOfTurnMs() { return endOfTurnMs(); },
      get language() { return resolveLanguage(); },
      get stopReason() { return stopReason; },
      get vadName() { return vad ? vad.name : null; },
      get micMode() { return micMode; },
      get micOpen() { return !!mic; },
      get tracker() { return tracker; },
      get diagnostics() { return snapshot(); },
      // The in-memory voice log (createEventLog), for the page's Copy voice
      // log and Send to PG1.
      get eventLog() { return eventLog; },
      // For tests and the page: push a frame straight into the detector.
      feedFrame: onFrame
    };
  }

  // ---------------------------------------------------------------------------
  // Browser helpers (used by index.html; harmless under Node).

  // Opens the microphone with echo cancellation, noise suppression and
  // automatic gain, and streams 16 kHz frames through an AudioWorklet
  // (ScriptProcessor where worklets are missing). Nothing is recorded.
  async function openMicrophone({ workletUrl = '/voice/vad-worklet.js', frameSamples = DEFAULTS.frameSamples, autoGain = true } = {}) {
    const nav = root.navigator;
    if (!nav || !nav.mediaDevices || !nav.mediaDevices.getUserMedia) throw new Error('Microphone is not available.');
    const stream = await nav.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: autoGain, channelCount: 1 } });
    const Ctor = root.AudioContext || root.webkitAudioContext;
    if (!Ctor) { stream.getTracks().forEach((t) => t.stop()); throw new Error('Web Audio is not available.'); }
    const ctx = new Ctor();
    if (ctx.state === 'suspended' && ctx.resume) { try { await ctx.resume(); } catch (e) { /* resumed on the next gesture */ } }
    const source = ctx.createMediaStreamSource(stream);
    let frameCb = null;
    const assembler = createFrameAssembler(ctx.sampleRate, (f) => { if (frameCb) frameCb(f); }, { frameSamples });
    let node;
    if (ctx.audioWorklet && typeof ctx.audioWorklet.addModule === 'function' && typeof root.AudioWorkletNode === 'function') {
      await ctx.audioWorklet.addModule(workletUrl);
      node = new root.AudioWorkletNode(ctx, 'pg1-vad-capture', { numberOfInputs: 1, numberOfOutputs: 0, channelCount: 1 });
      node.port.onmessage = (e) => { if (e.data instanceof Float32Array) assembler.push(e.data); };
      source.connect(node);
    } else {
      node = ctx.createScriptProcessor(4096, 1, 1);
      node.onaudioprocess = (e) => assembler.push(e.inputBuffer.getChannelData(0));
      source.connect(node);
      // Chrome only runs a ScriptProcessor that is connected to the output;
      // a muted gain keeps the mic out of the speaker.
      const mute = ctx.createGain();
      mute.gain.value = 0;
      node.connect(mute);
      mute.connect(ctx.destination);
    }
    return {
      onFrame(cb) { frameCb = cb; },
      get sampleRate() { return ctx.sampleRate; },
      async close() {
        frameCb = null;
        try { source.disconnect(); } catch (e) { /* ignore */ }
        try { node.disconnect(); } catch (e) { /* ignore */ }
        if (node.port) node.port.onmessage = null;
        stream.getTracks().forEach((t) => { try { t.stop(); } catch (e) { /* ignore */ } });
        try { await ctx.close(); } catch (e) { /* ignore */ }
      }
    };
  }

  // Loads onnxruntime-web from this app's own files (no CDN), once.
  let runtimePromise = null;
  function loadOnnxRuntime({ scriptUrl = '/voice/ort.wasm.min.js', wasmPath = '/voice/' } = {}) {
    if (runtimePromise) return runtimePromise;
    runtimePromise = new Promise((resolve, reject) => {
      const doc = root.document;
      if (root.ort && root.ort.InferenceSession) { resolve(root.ort); return; }
      if (!doc || !doc.createElement) { reject(new Error('no document')); return; }
      if (typeof root.WebAssembly === 'undefined') { reject(new Error('WebAssembly is not available')); return; }
      const s = doc.createElement('script');
      s.src = scriptUrl;
      s.async = true;
      s.onload = () => {
        const ort = root.ort;
        if (!ort || !ort.InferenceSession) { reject(new Error('onnxruntime-web did not load')); return; }
        try {
          ort.env.wasm.wasmPaths = wasmPath;
          ort.env.wasm.numThreads = 1;   // no SharedArrayBuffer needed
          ort.env.wasm.proxy = false;
          ort.env.logLevel = 'error';
        } catch (e) { /* defaults */ }
        resolve(ort);
      };
      s.onerror = () => reject(new Error('onnxruntime-web failed to load'));
      doc.head.appendChild(s);
    });
    runtimePromise.catch(() => { runtimePromise = null; });
    return runtimePromise;
  }

  return {
    DEFAULTS,
    createFrameAssembler,
    createEnergyVad,
    createSileroVad,
    loadVad,
    createTurnTracker,
    createEchoGate,
    normaliseWakeWord,
    echoSimilarity,
    isEchoOfSpoken,
    createSpokenLog,
    createEventLog,
    formatVoiceLog,
    phraseWords,
    isPhrasePrefix,
    isPhraseContained,
    isPhraseRevision,
    mergePhrase,
    pickAlternative,
    stripSendKeyword,
    createTranscriptBuffer,
    createConversation,
    openMicrophone,
    loadOnnxRuntime
  };
});
