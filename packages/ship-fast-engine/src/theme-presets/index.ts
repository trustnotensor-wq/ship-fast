export * from './schema'
export { presetsGroup1 } from './presets-group1'
export { presetsGroup2 } from './presets-group2'
export { presetsGroup3 } from './presets-group3'

import { presetsGroup1 } from './presets-group1'
import { presetsGroup2 } from './presets-group2'
import { presetsGroup3 } from './presets-group3'

export const defaultPresets: Record<string, import('./schema').ThemePreset> = {
  ...presetsGroup1,
  ...presetsGroup2,
  ...presetsGroup3,
}

export type ThemeStyles = (typeof defaultPresets)[string]['styles']
