/*
 * Made-up sample data, using the same js/data-source.js as the simulator.
 * Makes no outside calls. The simulated rounds are saved in the database between runs.
 */
import "../../../js/data-source.js";
import { getValue, putValue } from "../store.js";

const ScoreSource = globalThis.ScoreSource;

export const name = "sample";
export const roster = ScoreSource.roster;
export const scenarios = ScoreSource.scenarios;

/* Moves the sample rounds forward one step and returns the new snapshot. */
export async function refresh(env) {
  const state = await getValue(env, "sample_state");
  if (state) ScoreSource.importState(state);
  else ScoreSource.setScenario(scenarios[0].id);
  const snapshot = await ScoreSource.fetchSnapshot();
  await putValue(env, "sample_state", ScoreSource.exportState());
  return snapshot;
}

/* Development helper: restart the sample data with another scenario (multi, single, idle). */
export async function setScenario(env, id) {
  ScoreSource.setScenario(id);
  await putValue(env, "sample_state", ScoreSource.exportState());
}
