/*
 * Copied from hermes-agent apps/shared/src/index.ts @ 2bd378ed1b (MIT, Nous Research; see LICENSE).
 * Excerpt: the export statements for the modules copied here.
 */
export { hasAnsi, sanitizeAnsiForRender, stripAnsi } from './ansi'
export { fileUrlToNativePath } from './file-url'
export { compactNumber } from './format'
export * from './gateway-events'
export {
  DEFAULT_HEARTBEAT_DEADLINE_MS,
  DEFAULT_HEARTBEAT_INTERVAL_MS,
  type GatewayRequestId,
  isUndeliveredCorrectionRefusal,
  JSON_RPC_INTERNAL_ERROR,
  JSON_RPC_METHOD_NOT_FOUND,
  jsonRpcErrorFromFrame,
  type JsonRpcErrorPayload,
  type JsonRpcFrame,
  JsonRpcGatewayError,
  JsonRpcRequestChannel,
  type JsonRpcRequestChannelOptions,
  type JsonRpcTransport,
  type ServerRequest,
  type ServerRequestHandler,
  type ServerRequestParams,
  wireFrameText
} from './json-rpc-channel'
export {
  APPROVAL_RESPOND_TIMEOUT_MS,
  type ConnectionState,
  type GatewayClientOptions,
  GatewayEventHub,
  isGatewayWebSocketUrl,
  JsonRpcGatewayClient,
  type WebSocketLike
} from './json-rpc-gateway'
export {
  DEFAULT_REASONING_EFFORT,
  isReasoningEffort,
  REASONING_EFFORT_VALUES,
  REASONING_EFFORTS,
  type ReasoningEffort,
  type ReasoningEffortValue
} from './reasoning-effort'
export { randomUuid } from './session-http-mutations'
export { skillInvocationText } from './skill-scaffold'
export {
  type AliasCommandDispatchResponse,
  type CommandDispatchResponse,
  type ExecCommandDispatchResponse,
  looksLikeSlashCommand,
  parseCommandDispatch,
  type ParsedSlashCommand,
  parseSlashCommand,
  type PrefillCommandDispatchResponse,
  type SendCommandDispatchResponse,
  type SkillCommandDispatchResponse,
  SLASH_COMMAND_RE
} from './slash'
export {
  BROWSER_NATIVE_DIAL,
  buildHermesWebSocketUrl,
  type GatewayAuthMode,
  GatewayReauthRequiredError,
  type GatewayWsConnection,
  type GatewayWsUrlResult,
  type HermesWebSocketUrlOptions,
  isGatewayReauthRequired,
  normalizeBasePath,
  resolveGatewayWsUrl,
  type ResolveGatewayWsUrlDeps,
  type WebSocketAuthParam
} from './websocket-url'
