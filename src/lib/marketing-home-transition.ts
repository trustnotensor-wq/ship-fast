export const marketingHomeReturnState = {
  marketingHomeReturn: true,
} as const

export const marketingHomeDepartureState = {
  marketingHomeDeparture: true,
} as const

export const isMarketingHomeReturn = (state: unknown): boolean =>
  typeof state === 'object' &&
  state !== null &&
  'marketingHomeReturn' in state &&
  state.marketingHomeReturn === true

export const isMarketingHomeDeparture = (state: unknown): boolean =>
  typeof state === 'object' &&
  state !== null &&
  'marketingHomeDeparture' in state &&
  state.marketingHomeDeparture === true
