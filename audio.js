(() => {
  const AudioContext = window.AudioContext || window.webkitAudioContext;
  const preferenceKey = 'guess-school-audio';
  const eighth = 60 / 92 / 2;
  const lookahead = 0.16;

  // Eight bars in D minor. Null entries leave space between the melody notes.
  const score = [
    { bass: 38, fifth: 45, harmony: [50, 57, 64], melody: [69, null, 77, 76, null, 72, null, 69] },
    { bass: 34, fifth: 41, harmony: [50, 57, 65], melody: [65, null, 69, null, 72, null, 70, null] },
    { bass: 43, fifth: 50, harmony: [55, 58, 65], melody: [74, null, 70, 69, null, 67, null, 65] },
    { bass: 33, fifth: 40, harmony: [49, 55, 64], melody: [64, null, 69, 70, null, 73, null, 76] },
    { bass: 41, fifth: 45, harmony: [50, 57, 64], melody: [77, null, 81, 79, null, 76, 77, null] },
    { bass: 34, fifth: 41, harmony: [50, 57, 65], melody: [74, null, 72, null, 69, 70, null, 65] },
    { bass: 43, fifth: 50, harmony: [55, 62, 69], melody: [67, null, 70, null, 74, 72, null, 70] },
    { bass: 33, fifth: 40, harmony: [49, 55, 64], melody: [69, null, 73, null, 76, null, 70, 73] },
  ];

  const voices = {
    bell: { wave: 'sine', attack: 0.006, partial: [3, 0.12] },
    pluck: { wave: 'triangle', attack: 0.009, partial: [2, 0.09] },
    bass: { wave: 'triangle', attack: 0.018 },
    air: { wave: 'sine', attack: 0.32 },
    tick: { wave: 'sine', attack: 0.003, partial: [3.9, 0.19] },
  };

  // Each cue lists its voice, pitch, offset, length and level.
  const cues = {
    click: [['tick', 58, 0, 0.055, 0.055]],
    pop: [['pluck', 74, 0, 0.12, 0.09]],
    pick: [['pluck', 69, 0, 0.15, 0.12]],
    unpick: [['pluck', 62, 0, 0.13, 0.09]],
    start: [
      ['bass', 38, 0, 0.5, 0.17], ['pluck', 62, 0.08, 0.34, 0.13],
      ['pluck', 69, 0.19, 0.32, 0.14], ['bell', 76, 0.32, 0.56, 0.16],
    ],
    inquiry: [['pluck', 62, 0, 0.18, 0.13], ['pluck', 67, 0.085, 0.23, 0.14]],
    secret: [
      ['bell', 81, 0.21, 0.30, 0.14], ['bell', 77, 0.35, 0.38, 0.13],
      ['bell', 86, 0.47, 0.54, 0.10],
    ],
    reveal: [['bell', 76, 0.22, 0.43, 0.12], ['pluck', 65, 0.38, 0.33, 0.12]],
    event: [
      ['bell', 74, 0, 0.56, 0.19], ['bell', 81, 0.14, 0.55, 0.16],
      ['pluck', 67, 0.31, 0.34, 0.13],
    ],
    alarm: [
      ['bass', 45, 0, 0.30, 0.19], ['pluck', 61, 0, 0.26, 0.11],
      ['bass', 38, 0.21, 0.43, 0.16],
    ],
    victory: [
      ['bass', 38, 0, 1.30, 0.20], ['bell', 74, 0, 0.46, 0.16],
      ['bell', 78, 0.14, 0.48, 0.17], ['bell', 81, 0.29, 0.44, 0.15],
      ['pluck', 66, 0.46, 0.92, 0.11], ['pluck', 69, 0.46, 0.92, 0.12],
      ['bell', 86, 0.46, 1.05, 0.17],
    ],
  };

  let context;
  let master;
  let music;
  let effects;
  let scheduler;
  let suspendTimer;
  let starting;
  let nextNote = 0;
  let nextTime = 0;
  let scene = 'lobby';
  const musicLevels = { lobby: 0.55, game: 0.9, result: 0 };
  const activeNotes = new Set();
  let enabled = Boolean(AudioContext);
  try { enabled &&= localStorage.getItem(preferenceKey) !== 'off'; } catch {}

  function note(voiceName, midi, time, length, level, output) {
    const { wave, attack, partial } = voices[voiceName];
    const frequency = 440 * 2 ** ((midi - 69) / 12);
    const envelope = context.createGain();
    envelope.gain.setValueAtTime(0, time);
    envelope.gain.linearRampToValueAtTime(level, time + attack);
    envelope.gain.exponentialRampToValueAtTime(0.0001, time + length);
    envelope.connect(output);
    activeNotes.add(envelope);

    const oscillator = context.createOscillator();
    oscillator.type = wave;
    oscillator.frequency.value = frequency;
    oscillator.connect(envelope);
    oscillator.start(time);
    oscillator.stop(time + length);
    oscillator.onended = () => {
      oscillator.disconnect();
      envelope.disconnect();
      activeNotes.delete(envelope);
    };

    if (partial) {
      const harmonic = context.createOscillator();
      const overtone = context.createGain();
      harmonic.frequency.value = frequency * partial[0];
      overtone.gain.value = partial[1];
      harmonic.connect(overtone);
      overtone.connect(envelope);
      harmonic.start(time);
      harmonic.stop(time + length);
      harmonic.onended = () => {
        harmonic.disconnect();
        overtone.disconnect();
      };
    }
  }

  function scheduleBeat(step, time) {
    const bar = score[Math.floor(step / 8)];
    const beat = step % 8;
    const melody = bar.melody[beat];
    if (melody !== null) note('bell', melody, time, 0.52, 0.075, music);
    if (beat === 0 || beat === 3 || beat === 6) {
      note('bass', beat === 3 ? bar.fifth : bar.bass, time, 0.4, beat === 0 ? 0.13 : 0.075, music);
    }
    if (beat === 0) {
      bar.harmony.forEach(pitch => note('air', pitch, time, eighth * 8, 0.044, music));
    }
    if (scene === 'game' && beat % 2 === 1) {
      note('tick', 46, time, 0.06, 0.035, music);
      if (beat === 3 || beat === 7) note('pluck', bar.harmony[beat === 3 ? 1 : 0], time, 0.33, 0.055, music);
    }
  }

  function schedule() {
    const now = context.currentTime;
    if (nextTime < now) nextTime = now + 0.035;
    while (nextTime < now + lookahead) {
      scheduleBeat(nextNote, nextTime);
      nextNote = (nextNote + 1) % (score.length * 8);
      nextTime += eighth;
    }
  }

  function updateMusic() {
    if (!context) return;
    const now = context.currentTime;
    music.gain.cancelScheduledValues(now);
    music.gain.setTargetAtTime(musicLevels[scene], now, 0.22);
    const shouldPlay = enabled && !document.hidden && context.state === 'running' && scene !== 'result';
    if (shouldPlay && !scheduler) {
      nextTime = now + 0.055;
      schedule();
      scheduler = window.setInterval(schedule, 55);
    } else if (!shouldPlay && scheduler) {
      clearInterval(scheduler);
      scheduler = undefined;
    }
  }

  function unlock() {
    if (!AudioContext || !enabled || document.hidden) return;
    clearTimeout(suspendTimer);
    if (!context) {
      try {
        context = new AudioContext();
      } catch {
        return;
      }
      master = context.createGain();
      music = context.createGain();
      effects = context.createGain();
      master.gain.value = 0;
      music.gain.value = 0;
      music.connect(master);
      effects.connect(master);
      master.connect(context.destination);
    }

    const now = context.currentTime;
    master.gain.cancelScheduledValues(now);
    master.gain.setTargetAtTime(0.75, now, 0.025);
    if (context.state === 'running') {
      if (!scheduler && scene !== 'result') updateMusic();
    } else if (!starting) {
      starting = context.resume().then(updateMusic).catch(() => {}).finally(() => { starting = undefined; });
    }
  }

  function pause() {
    if (!context) return;
    clearInterval(scheduler);
    scheduler = undefined;
    const now = context.currentTime;
    master.gain.cancelScheduledValues(now);
    master.gain.setTargetAtTime(0, now, 0.014);
    clearTimeout(suspendTimer);
    suspendTimer = setTimeout(() => {
      if (enabled && !document.hidden) return;
      activeNotes.forEach(envelope => envelope.disconnect());
      activeNotes.clear();
      context.suspend().catch(() => {});
    }, 90);
  }

  function play(cue) {
    if (!enabled || document.hidden || !context || (context.state !== 'running' && !starting)) return;
    const time = context.currentTime + 0.012;
    if (cue !== 'click' && cue !== 'pick' && cue !== 'unpick' && cue !== 'pop' && scene !== 'result') {
      music.gain.cancelScheduledValues(time);
      music.gain.setTargetAtTime(musicLevels[scene] * 0.48, time, 0.055);
      music.gain.setTargetAtTime(musicLevels[scene], time + 0.60, 0.26);
    }
    cues[cue].forEach(([voice, pitch, offset, length, level]) => {
      note(voice, pitch, time + offset, length, level, effects);
    });
  }

  function setScene(nextScene) {
    if (nextScene === scene) return;
    scene = nextScene;
    if (scene === 'game') nextNote = 0;
    updateMusic();
  }

  function toggle() {
    if (!AudioContext) return false;
    enabled = !enabled;
    try { localStorage.setItem(preferenceKey, enabled ? 'on' : 'off'); } catch {}
    if (enabled) {
      unlock();
      play('pop');
    } else {
      pause();
    }
    return enabled;
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) pause();
    else if (context) unlock();
  });
  window.addEventListener('click', event => {
    if (event.target.closest?.('#soundToggleBtn')) return;
    if (enabled && context?.state !== 'running') unlock();
  }, true);
  window.gameAudio = { play, setScene, toggle, get enabled() { return enabled; } };
})();
