// The live five-round contract supersedes fixed teams, points and countdowns.
// Both private embedded play and public play derive from game-live/rounds.json
// through build-story-game; assets/pen-game-story.json is historical only.
import {buildStoryGame} from './build-story-game.mjs';
console.log(JSON.stringify(buildStoryGame(process.argv.includes('--write'))));
