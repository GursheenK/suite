// Generated from src/apps/writer/client/contract.json. Do not edit.
import type { MutationRef, PageRef, QueryRef } from '@/platform/transport'

export type DocumentOutputConversionStatus = {
  state: string
  reason?: string
  rooms?: DocumentOutputRooms
}

export type DocumentOutputRooms = {
  epoch: number
  keys: Array<string>
  epoch_seconds: number
  server_time: number
}

export type DocumentInput = { name: string }

export type DocumentOutput = {
  name: string
  collab?: number
  content?: string | null
  html?: string | null
  ycomments?: string | null
  settings?: string | { [key: string]: unknown } | null
  conversion?: DocumentOutputConversionStatus
  content_modified?: string
}

export type DocumentError = 'DoesNotExistError' | 'PermissionError'

const operationDocument: QueryRef<DocumentInput, DocumentOutput, DocumentError> = {
  id: 'document',
  owner: 'writer',
  kind: 'query',
  publicName: 'documents.get',
  method: 'GET',
  path: 'documents/{name}',
  prefix: '/api/suite/writer/',
  pathParams: ['name'],
  nodeParams: [],
  entity: null,
  errors: ['DoesNotExistError', 'PermissionError'],
  loadValidators: async () => (await import('./validators')).operationDocument,
}

export type DocumentSettingsInput = { data: string; name: string }

export type DocumentSettingsOutput = null

export type DocumentSettingsError =
  'DoesNotExistError' | 'DriveNotFound' | 'DriveForbidden' | 'DriveLocked'

const operationDocumentSettings: MutationRef<
  DocumentSettingsInput,
  DocumentSettingsOutput,
  DocumentSettingsError
> = {
  id: 'document_settings',
  owner: 'writer',
  kind: 'mutation',
  publicName: 'documents.updateSettings',
  empty: true,
  method: 'POST',
  path: 'documents/{name}/settings',
  prefix: '/api/suite/writer/',
  pathParams: ['name'],
  nodeParams: [],
  entity: null,
  errors: ['DoesNotExistError', 'DriveNotFound', 'DriveForbidden', 'DriveLocked'],
  loadValidators: async () => (await import('./validators')).operationDocumentSettings,
}

export type DocumentCreateOutputAccessShape = {
  role?: number
  via_link?: string | null
  source_node?: string | null
  source_principal?: string | null
  can_manage?: boolean
}

export type DocumentCreateOutputAudienceShape = {
  kind: 'public' | 'organization' | 'link' | 'people'
  people: number
}

export type DocumentCreateOutputBreadcrumbShape = {
  name: string
  title: string
  kind: string
  role: number
}

export type DocumentCreateOutputPerson = {
  id: string
  full_name: string
  user_image: string | null
  email: string | null
}

export type DocumentCreateOutputPreviewShape = { url: string; expires: number }

export type DocumentCreateInput = { parent: string; title: string; markdown: string }

export type DocumentCreateOutput = {
  name: string
  title: string
  kind: string
  parent_node: string | null
  root: string
  state: string
  trash_root: string | null
  size: number
  mime: string | null
  url: string | null
  content_doctype: string | null
  content_docname: string | null
  is_template: number
  owner: DocumentCreateOutputPerson
  creation: string | null
  modified: string | null
  content_modified: string | null
  access?: DocumentCreateOutputAccessShape
  audience?: DocumentCreateOutputAudienceShape
  breadcrumbs?: Array<DocumentCreateOutputBreadcrumbShape>
  contents_size?: number
  preview?: DocumentCreateOutputPreviewShape | null
  opened_at?: string | null
  favourite?: boolean
  rev: number
}

export type DocumentCreateError =
  | 'DriveError'
  | 'RateLimitExceededError'
  | 'DriveNotFound'
  | 'DriveForbidden'
  | 'DriveLocked'
  | 'DriveLinkExpired'
  | 'MarkdownRefused'
  | 'WriteRefused'
  | 'WriteBusy'
  | 'DriveConflict'

const operationDocumentCreate: MutationRef<
  DocumentCreateInput,
  DocumentCreateOutput,
  DocumentCreateError
> = {
  id: 'document_create',
  owner: 'writer',
  kind: 'mutation',
  publicName: 'documents.create',
  method: 'POST',
  path: 'documents',
  prefix: '/api/suite/writer/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: [
    'DriveError',
    'RateLimitExceededError',
    'DriveNotFound',
    'DriveForbidden',
    'DriveLocked',
    'DriveLinkExpired',
    'MarkdownRefused',
    'WriteRefused',
    'WriteBusy',
    'DriveConflict',
  ],
  loadValidators: async () => (await import('./validators')).operationDocumentCreate,
}

export type DocumentWriteOutputAccessShape = {
  role?: number
  via_link?: string | null
  source_node?: string | null
  source_principal?: string | null
  can_manage?: boolean
}

export type DocumentWriteOutputAudienceShape = {
  kind: 'public' | 'organization' | 'link' | 'people'
  people: number
}

export type DocumentWriteOutputBreadcrumbShape = {
  name: string
  title: string
  kind: string
  role: number
}

export type DocumentWriteOutputPerson = {
  id: string
  full_name: string
  user_image: string | null
  email: string | null
}

export type DocumentWriteOutputPreviewShape = { url: string; expires: number }

export type DocumentWriteInput = { markdown: string; mode: 'replace' | 'append'; node: string }

export type DocumentWriteOutput = {
  name: string
  title: string
  kind: string
  parent_node: string | null
  root: string
  state: string
  trash_root: string | null
  size: number
  mime: string | null
  url: string | null
  content_doctype: string | null
  content_docname: string | null
  is_template: number
  owner: DocumentWriteOutputPerson
  creation: string | null
  modified: string | null
  content_modified: string | null
  access?: DocumentWriteOutputAccessShape
  audience?: DocumentWriteOutputAudienceShape
  breadcrumbs?: Array<DocumentWriteOutputBreadcrumbShape>
  contents_size?: number
  preview?: DocumentWriteOutputPreviewShape | null
  opened_at?: string | null
  favourite?: boolean
  rev: number
}

export type DocumentWriteError =
  | 'DriveError'
  | 'RateLimitExceededError'
  | 'DriveNotFound'
  | 'DriveForbidden'
  | 'DriveLocked'
  | 'DriveLinkExpired'
  | 'MarkdownRefused'
  | 'WriteRefused'
  | 'WriteBusy'

const operationDocumentWrite: MutationRef<
  DocumentWriteInput,
  DocumentWriteOutput,
  DocumentWriteError
> = {
  id: 'document_write',
  owner: 'writer',
  kind: 'mutation',
  publicName: 'documents.write',
  method: 'POST',
  path: 'documents/{node}/body',
  prefix: '/api/suite/writer/',
  pathParams: ['node'],
  nodeParams: ['node'],
  entity: null,
  errors: [
    'DriveError',
    'RateLimitExceededError',
    'DriveNotFound',
    'DriveForbidden',
    'DriveLocked',
    'DriveLinkExpired',
    'MarkdownRefused',
    'WriteRefused',
    'WriteBusy',
  ],
  loadValidators: async () => (await import('./validators')).operationDocumentWrite,
}

export type FlowStatusInput = Record<string, never>

export type FlowStatusOutput = { ready: boolean }

export type FlowStatusError = 'RateLimitExceededError'

const operationFlowStatus: QueryRef<FlowStatusInput, FlowStatusOutput, FlowStatusError> = {
  id: 'flow_status',
  owner: 'writer',
  kind: 'query',
  publicName: 'flow.status',
  method: 'GET',
  path: 'flow-status',
  prefix: '/api/suite/writer/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['RateLimitExceededError'],
  loadValidators: async () => (await import('./validators')).operationFlowStatus,
}

export type AskStartOutputCaughtUp = {
  since: string | null
  mode: 'changes' | 'first' | 'unrecorded' | 'stale'
  editors: Array<string>
  comments: number
  lines: Array<AskStartOutputCaughtUpLine>
}

export type AskStartOutputCaughtUpLine = { place: string | null; line: string }

export type AskStartOutputPresenting = { step: 'writing' | 'making' | 'ready'; node: string | null }

export type AskStartOutputSummedThread = { thread: string; line: string; waiting: boolean }

export type AskStartInput = { question: string; node: string }

export type AskStartOutput = {
  session: string
  kind: 'ask' | 'summary' | 'catch_up' | 'presentation'
  status: 'working' | 'answered' | 'failed' | 'capped'
  question: string
  answer: string | null
  places: Array<string>
  threads: Array<AskStartOutputSummedThread>
  more: number
  catch_up: AskStartOutputCaughtUp | null
  presentation: AskStartOutputPresenting | null
}

export type AskStartError =
  'DriveError' | 'DriveNotFound' | 'RateLimitExceededError' | 'FlowNotReady' | 'NotSupportedYet'

const operationAskStart: MutationRef<AskStartInput, AskStartOutput, AskStartError> = {
  id: 'ask_start',
  owner: 'writer',
  kind: 'mutation',
  publicName: 'asks.create',
  method: 'POST',
  path: 'documents/{node}/asks',
  prefix: '/api/suite/writer/',
  pathParams: ['node'],
  nodeParams: ['node'],
  entity: null,
  errors: [
    'DriveError',
    'DriveNotFound',
    'RateLimitExceededError',
    'FlowNotReady',
    'NotSupportedYet',
  ],
  loadValidators: async () => (await import('./validators')).operationAskStart,
}

export type AskSumUpOutputCaughtUp = {
  since: string | null
  mode: 'changes' | 'first' | 'unrecorded' | 'stale'
  editors: Array<string>
  comments: number
  lines: Array<AskSumUpOutputCaughtUpLine>
}

export type AskSumUpOutputCaughtUpLine = { place: string | null; line: string }

export type AskSumUpOutputPresenting = { step: 'writing' | 'making' | 'ready'; node: string | null }

export type AskSumUpOutputSummedThread = { thread: string; line: string; waiting: boolean }

export type AskSumUpInput = { node: string }

export type AskSumUpOutput = {
  session: string
  kind: 'ask' | 'summary' | 'catch_up' | 'presentation'
  status: 'working' | 'answered' | 'failed' | 'capped'
  question: string
  answer: string | null
  places: Array<string>
  threads: Array<AskSumUpOutputSummedThread>
  more: number
  catch_up: AskSumUpOutputCaughtUp | null
  presentation: AskSumUpOutputPresenting | null
}

export type AskSumUpError =
  'DriveError' | 'DriveNotFound' | 'RateLimitExceededError' | 'FlowNotReady' | 'NotSupportedYet'

const operationAskSumUp: MutationRef<AskSumUpInput, AskSumUpOutput, AskSumUpError> = {
  id: 'ask_sum_up',
  owner: 'writer',
  kind: 'mutation',
  publicName: 'asks.sumUp',
  method: 'POST',
  path: 'documents/{node}/comment-summaries',
  prefix: '/api/suite/writer/',
  pathParams: ['node'],
  nodeParams: ['node'],
  entity: null,
  errors: [
    'DriveError',
    'DriveNotFound',
    'RateLimitExceededError',
    'FlowNotReady',
    'NotSupportedYet',
  ],
  loadValidators: async () => (await import('./validators')).operationAskSumUp,
}

export type AskCatchUpOutputCaughtUp = {
  since: string | null
  mode: 'changes' | 'first' | 'unrecorded' | 'stale'
  editors: Array<string>
  comments: number
  lines: Array<AskCatchUpOutputCaughtUpLine>
}

export type AskCatchUpOutputCaughtUpLine = { place: string | null; line: string }

export type AskCatchUpOutputPresenting = {
  step: 'writing' | 'making' | 'ready'
  node: string | null
}

export type AskCatchUpOutputSummedThread = { thread: string; line: string; waiting: boolean }

export type AskCatchUpInput = { node: string }

export type AskCatchUpOutput = {
  session: string
  kind: 'ask' | 'summary' | 'catch_up' | 'presentation'
  status: 'working' | 'answered' | 'failed' | 'capped'
  question: string
  answer: string | null
  places: Array<string>
  threads: Array<AskCatchUpOutputSummedThread>
  more: number
  catch_up: AskCatchUpOutputCaughtUp | null
  presentation: AskCatchUpOutputPresenting | null
}

export type AskCatchUpError =
  'DriveError' | 'DriveNotFound' | 'RateLimitExceededError' | 'FlowNotReady' | 'NotSupportedYet'

const operationAskCatchUp: MutationRef<AskCatchUpInput, AskCatchUpOutput, AskCatchUpError> = {
  id: 'ask_catch_up',
  owner: 'writer',
  kind: 'mutation',
  publicName: 'asks.catchUp',
  method: 'POST',
  path: 'documents/{node}/catch-ups',
  prefix: '/api/suite/writer/',
  pathParams: ['node'],
  nodeParams: ['node'],
  entity: null,
  errors: [
    'DriveError',
    'DriveNotFound',
    'RateLimitExceededError',
    'FlowNotReady',
    'NotSupportedYet',
  ],
  loadValidators: async () => (await import('./validators')).operationAskCatchUp,
}

export type PresentationEarlierOutputEarlier = { node: string; made_on: string }

export type PresentationEarlierInput = { node: string }

export type PresentationEarlierOutput = { earlier: PresentationEarlierOutputEarlier | null }

export type PresentationEarlierError = 'DriveNotFound' | 'RateLimitExceededError'

const operationPresentationEarlier: QueryRef<
  PresentationEarlierInput,
  PresentationEarlierOutput,
  PresentationEarlierError
> = {
  id: 'presentation_earlier',
  owner: 'writer',
  kind: 'query',
  publicName: 'presentations.earlier',
  method: 'GET',
  path: 'documents/{node}/presentations',
  prefix: '/api/suite/writer/',
  pathParams: ['node'],
  nodeParams: ['node'],
  entity: null,
  errors: ['DriveNotFound', 'RateLimitExceededError'],
  loadValidators: async () => (await import('./validators')).operationPresentationEarlier,
}

export type PresentationMakeOutputCaughtUp = {
  since: string | null
  mode: 'changes' | 'first' | 'unrecorded' | 'stale'
  editors: Array<string>
  comments: number
  lines: Array<PresentationMakeOutputCaughtUpLine>
}

export type PresentationMakeOutputCaughtUpLine = { place: string | null; line: string }

export type PresentationMakeOutputPresenting = {
  step: 'writing' | 'making' | 'ready'
  node: string | null
}

export type PresentationMakeOutputSummedThread = { thread: string; line: string; waiting: boolean }

export type PresentationMakeInput = { node: string }

export type PresentationMakeOutput = {
  session: string
  kind: 'ask' | 'summary' | 'catch_up' | 'presentation'
  status: 'working' | 'answered' | 'failed' | 'capped'
  question: string
  answer: string | null
  places: Array<string>
  threads: Array<PresentationMakeOutputSummedThread>
  more: number
  catch_up: PresentationMakeOutputCaughtUp | null
  presentation: PresentationMakeOutputPresenting | null
}

export type PresentationMakeError =
  'DriveError' | 'DriveNotFound' | 'RateLimitExceededError' | 'FlowNotReady' | 'NotSupportedYet'

const operationPresentationMake: MutationRef<
  PresentationMakeInput,
  PresentationMakeOutput,
  PresentationMakeError
> = {
  id: 'presentation_make',
  owner: 'writer',
  kind: 'mutation',
  publicName: 'presentations.create',
  method: 'POST',
  path: 'documents/{node}/presentations',
  prefix: '/api/suite/writer/',
  pathParams: ['node'],
  nodeParams: ['node'],
  entity: null,
  errors: [
    'DriveError',
    'DriveNotFound',
    'RateLimitExceededError',
    'FlowNotReady',
    'NotSupportedYet',
  ],
  loadValidators: async () => (await import('./validators')).operationPresentationMake,
}

export type AskStateOutputCaughtUp = {
  since: string | null
  mode: 'changes' | 'first' | 'unrecorded' | 'stale'
  editors: Array<string>
  comments: number
  lines: Array<AskStateOutputCaughtUpLine>
}

export type AskStateOutputCaughtUpLine = { place: string | null; line: string }

export type AskStateOutputPresenting = { step: 'writing' | 'making' | 'ready'; node: string | null }

export type AskStateOutputSummedThread = { thread: string; line: string; waiting: boolean }

export type AskStateInput = { session: string }

export type AskStateOutput = {
  session: string
  kind: 'ask' | 'summary' | 'catch_up' | 'presentation'
  status: 'working' | 'answered' | 'failed' | 'capped'
  question: string
  answer: string | null
  places: Array<string>
  threads: Array<AskStateOutputSummedThread>
  more: number
  catch_up: AskStateOutputCaughtUp | null
  presentation: AskStateOutputPresenting | null
}

export type AskStateError = 'DriveNotFound' | 'RateLimitExceededError'

const operationAskState: QueryRef<AskStateInput, AskStateOutput, AskStateError> = {
  id: 'ask_state',
  owner: 'writer',
  kind: 'query',
  publicName: 'asks.get',
  method: 'GET',
  path: 'asks/{session}',
  prefix: '/api/suite/writer/',
  pathParams: ['session'],
  nodeParams: [],
  entity: null,
  errors: ['DriveNotFound', 'RateLimitExceededError'],
  loadValidators: async () => (await import('./validators')).operationAskState,
}

export type AskFollowUpOutputCaughtUp = {
  since: string | null
  mode: 'changes' | 'first' | 'unrecorded' | 'stale'
  editors: Array<string>
  comments: number
  lines: Array<AskFollowUpOutputCaughtUpLine>
}

export type AskFollowUpOutputCaughtUpLine = { place: string | null; line: string }

export type AskFollowUpOutputPresenting = {
  step: 'writing' | 'making' | 'ready'
  node: string | null
}

export type AskFollowUpOutputSummedThread = { thread: string; line: string; waiting: boolean }

export type AskFollowUpInput = { question: string; session: string }

export type AskFollowUpOutput = {
  session: string
  kind: 'ask' | 'summary' | 'catch_up' | 'presentation'
  status: 'working' | 'answered' | 'failed' | 'capped'
  question: string
  answer: string | null
  places: Array<string>
  threads: Array<AskFollowUpOutputSummedThread>
  more: number
  catch_up: AskFollowUpOutputCaughtUp | null
  presentation: AskFollowUpOutputPresenting | null
}

export type AskFollowUpError =
  'DriveError' | 'DriveNotFound' | 'RateLimitExceededError' | 'FlowNotReady' | 'NotSupportedYet'

const operationAskFollowUp: MutationRef<AskFollowUpInput, AskFollowUpOutput, AskFollowUpError> = {
  id: 'ask_follow_up',
  owner: 'writer',
  kind: 'mutation',
  publicName: 'asks.followUp',
  method: 'POST',
  path: 'asks/{session}/questions',
  prefix: '/api/suite/writer/',
  pathParams: ['session'],
  nodeParams: [],
  entity: null,
  errors: [
    'DriveError',
    'DriveNotFound',
    'RateLimitExceededError',
    'FlowNotReady',
    'NotSupportedYet',
  ],
  loadValidators: async () => (await import('./validators')).operationAskFollowUp,
}

export type AskStopOutputCaughtUp = {
  since: string | null
  mode: 'changes' | 'first' | 'unrecorded' | 'stale'
  editors: Array<string>
  comments: number
  lines: Array<AskStopOutputCaughtUpLine>
}

export type AskStopOutputCaughtUpLine = { place: string | null; line: string }

export type AskStopOutputPresenting = { step: 'writing' | 'making' | 'ready'; node: string | null }

export type AskStopOutputSummedThread = { thread: string; line: string; waiting: boolean }

export type AskStopInput = { session: string }

export type AskStopOutput = {
  session: string
  kind: 'ask' | 'summary' | 'catch_up' | 'presentation'
  status: 'working' | 'answered' | 'failed' | 'capped'
  question: string
  answer: string | null
  places: Array<string>
  threads: Array<AskStopOutputSummedThread>
  more: number
  catch_up: AskStopOutputCaughtUp | null
  presentation: AskStopOutputPresenting | null
}

export type AskStopError =
  'DriveError' | 'DriveNotFound' | 'RateLimitExceededError' | 'FlowNotReady'

const operationAskStop: MutationRef<AskStopInput, AskStopOutput, AskStopError> = {
  id: 'ask_stop',
  owner: 'writer',
  kind: 'mutation',
  publicName: 'asks.stop',
  method: 'POST',
  path: 'asks/{session}/stop',
  prefix: '/api/suite/writer/',
  pathParams: ['session'],
  nodeParams: [],
  entity: null,
  errors: ['DriveError', 'DriveNotFound', 'RateLimitExceededError', 'FlowNotReady'],
  loadValidators: async () => (await import('./validators')).operationAskStop,
}

export type AgentGuideInput = Record<string, never>

export type AgentGuideOutput = Blob

export type AgentGuideError = never

const operationAgentGuide: QueryRef<AgentGuideInput, AgentGuideOutput, AgentGuideError> = {
  id: 'agent_guide',
  owner: 'writer',
  kind: 'query',
  publicName: 'agentGuide.read',
  bytes: true,
  method: 'GET',
  path: 'agent-guide',
  prefix: '/api/suite/writer/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: [],
  loadValidators: async () => (await import('./validators')).operationAgentGuide,
}

export type OldBodyInput = { node: string }

export type OldBodyOutput = { content?: string }

export type OldBodyError = never

const operationOldBody: QueryRef<OldBodyInput, OldBodyOutput, OldBodyError> = {
  id: 'old_body',
  owner: 'writer',
  kind: 'query',
  publicName: 'documents.oldBody',
  method: 'GET',
  path: '/api/v2/method/suite.writer.api.docs.old_body',
  prefix: '/api/suite/writer/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: [],
  loadValidators: async () => (await import('./validators')).operationOldBody,
}

export type ConvertVersionInput = { node: string; seq: number }

export type ConvertVersionOutput = { state?: string; reason?: string; pending?: boolean }

export type ConvertVersionError = never

const operationConvertVersion: MutationRef<
  ConvertVersionInput,
  ConvertVersionOutput,
  ConvertVersionError
> = {
  id: 'convert_version',
  owner: 'writer',
  kind: 'mutation',
  publicName: 'versions.convert',
  method: 'POST',
  path: '/api/v2/method/suite.writer.api.docs.convert_version',
  prefix: '/api/suite/writer/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: [],
  loadValidators: async () => (await import('./validators')).operationConvertVersion,
}

export const api = {
  documents: {
    get: operationDocument,
    updateSettings: operationDocumentSettings,
    create: operationDocumentCreate,
    write: operationDocumentWrite,
    oldBody: operationOldBody,
  },
  flow: {
    status: operationFlowStatus,
  },
  asks: {
    create: operationAskStart,
    sumUp: operationAskSumUp,
    catchUp: operationAskCatchUp,
    get: operationAskState,
    followUp: operationAskFollowUp,
    stop: operationAskStop,
  },
  presentations: {
    earlier: operationPresentationEarlier,
    create: operationPresentationMake,
  },
  agentGuide: {
    read: operationAgentGuide,
  },
  versions: {
    convert: operationConvertVersion,
  },
} as const
