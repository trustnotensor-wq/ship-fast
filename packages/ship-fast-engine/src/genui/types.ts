// Lakebed type contracts shared by the Convex backend generator.

export interface LakebedField {
  type: 'string' | 'number'
  default: string | number
  seedFromProps: boolean
}

export interface LakebedTable {
  name: string
  fields: Record<string, LakebedField>
}

export interface LakebedQuery {
  name: string
  table: string
  body: string
}

export interface LakebedMutation {
  name: string
  table: string
  body: string
}

export interface LakebedDefinition {
  tables: LakebedTable[]
  queries: LakebedQuery[]
  mutations: LakebedMutation[]
}
