// Loads the sim's models. They're packed (tools/shrink.mjs), so three's own
// loader needs the unpacker.

import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";

export const modelLoader = () => new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
