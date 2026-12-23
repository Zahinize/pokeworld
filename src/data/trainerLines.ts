/**
 * What the three trainers say in the two boat scenes — the arrival before a first dive and the finale after the
 * last level. Kept on its own, importing nothing, so the scenes (src/engine/cinematic), the sim checks and the voice
 * builder (scripts/buildTrainerVoices.mjs, which records every line here as an audio clip) all read one script.
 * Changing a line means re-running the builder, or the picture and the voice will disagree.
 */

/** Who says what, per diver: [speaker id, line] × 3. Short on purpose: each is on screen for about a second. */
export const ARRIVAL_LINES: Record<string, readonly [string, string][]> = {
  kai: [['marin', 'Race you to the first catch?'], ['kai', "You're staying on the boat. I win."], ['juno', 'Back by sunset, hotshot!']],
  marin: [['kai', 'Bring me back something shiny!'], ['marin', 'Only if it follows me home.'], ['juno', 'Mind the big ones down there!']],
  juno: [['kai', 'Got the map, navigator?'], ['juno', 'The reef is the map.'], ['marin', 'Wave if you get lost!']],
};

/** Who says what, per trainer. First the two friends congratulate them, one line each, right after the handshakes
 *  (USER REQUEST 2026-12-22); then the banter: a friend asks, the trainer brags, the other friend asks what is next,
 *  the trainer names it. Short on purpose: each is on screen for under three seconds. */
export const FINALE_LINES: Record<string, readonly [string, string][]> = {
  kai: [
    ['marin', 'You did it! You beat the Sea World!'], ['juno', 'Congratulations, Sea World champion!'],
    ['marin', 'Well? Did the sea eat you alive?'], ['kai', 'Sea World: conquered. Kyogre too!'], ['juno', "Show-off. So what's next, champ?"], ['kai', 'Forest World. Full throttle!'],
  ],
  marin: [
    ['kai', 'Yes! You conquered the Sea World!'], ['juno', 'Congrats, Marin! What a dive!'],
    ['juno', "You're back! Tell us everything!"], ['marin', 'Sea World is done. Kyogre bowed.'], ['kai', 'No way... What do we chase now?'], ['marin', 'Forest World. Try to keep up!'],
  ],
  juno: [
    ['kai', 'You did it! The Sea World is beaten!'], ['marin', 'Congrats, Juno! You conquered it!'],
    ['kai', "There's our navigator! How deep?"], ['juno', 'All the way. Sea World: cleared.'], ['marin', "Even Kyogre? Okay, I'm impressed."], ['juno', 'Next heading: Forest World!'],
  ],
};
/** How many of a finale's lines are the congratulations that open it. */
export const FINALE_CONGRATS = 2;
export const FINALE_CARD = 'Next stop: Forest World';

/** The recorded clip for a line: the scene, whose scene it is (the diver, the trainer who won), the line's number. */
export const voiceClip = (scene: 'arrival' | 'finale', trainer: string, line: number) => `/audio/voices/${scene}-${trainer}-${line}.m4a`;
