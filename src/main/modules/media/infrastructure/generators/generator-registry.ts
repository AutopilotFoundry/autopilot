import type { GeneratorPort, GeneratorRegistryPort } from '../../application/ports/generator.port';

import { ElevenLabsGenerator } from './elevenlabs.generator';
import { FalGenerator } from './fal.generator';
import { OpenAiGenerator } from './openai.generator';

export class GeneratorRegistry implements GeneratorRegistryPort {
  private readonly generators: GeneratorPort[] = [
    new FalGenerator(),
    new OpenAiGenerator(),
    new ElevenLabsGenerator(),
  ];

  public find(provider: string): GeneratorPort | null {
    return this.generators.find(generator => generator.provider === provider) ?? null;
  }
}
