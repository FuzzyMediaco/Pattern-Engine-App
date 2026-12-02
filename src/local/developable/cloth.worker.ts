import { solveFabric } from './cloth';
import type { loftMesh, StudyMaterial } from './loftAssembly';

self.onmessage = ({data}:MessageEvent<{mesh:ReturnType<typeof loftMesh>;material:StudyMaterial}>) => {
  try {
    const result=solveFabric(data.mesh,data.material);
    self.postMessage({result});
  } catch (error) {
    self.postMessage({error:error instanceof Error?error.message:'Fabric calculation failed.'});
  }
};
