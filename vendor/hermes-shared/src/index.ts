/*
 * Copied from hermes-agent apps/shared/src/index.ts @ d8778557d3 (MIT, Nous Research; see LICENSE).
 * Excerpt: the export statements for the modules copied here.
 */
export { hasAnsi, sanitizeAnsiForRender, stripAnsi } from './ansi'
export { fileUrlToNativePath, pathToFileUrl } from './file-url'
export { compactNumber } from './format'
export * from './gateway-events'
export { type GatewayFailureKind, gatewayFailureKind, GatewayTransportError, requestTimedOutText } from './gateway-failure'
export {
  decideLivenessForceClose,
  LIVENESS_PROBE_FAILURE_STREAK,
  LIVENESS_PROBE_TIMEOUT_MS,
  LIVENESS_REPROBE_DELAY_MS,
  type LivenessForceCloseDecision,
  type LivenessForceCloseInput,
  type LivenessForceCloseReason,
  probeGatewayLiveness
} from './gateway-liveness-policy'
export {
  DEFAULT_HEARTBEAT_DEADLINE_MS,
  DEFAULT_HEARTBEAT_INTERVAL_MS,
  type GatewayRequestId,
  isUndeliveredCorrectionRefusal,
  JSON_RPC_INTERNAL_ERROR,
  JSON_RPC_METHOD_NOT_FOUND,
  jsonRpcErrorFromFrame,
  type JsonRpcErrorPayload,
  jsonRpcErrorReason,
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
  isRelayGatewayCloseCode,
  JsonRpcGatewayClient,
  type SocketCloseInfo,
  type WebSocketLike,
  WS_CLOSE_GATEWAY_LOST,
  WS_CLOSE_GATEWAY_UNAVAILABLE
} from './json-rpc-gateway'
export {
  DEFAULT_REASONING_EFFORT,
  isReasoningEffort,
  REASONING_EFFORT_VALUES,
  REASONING_EFFORTS,
  type ReasoningEffort,
  type ReasoningEffortValue
} from './reasoning-effort'
export { isDefinitiveSessionMutationRejection, randomUuid } from './session-http-mutations'
export { skillInvocationText } from './skill-scaffold'
export {
  type AliasCommandDispatchResponse,
  type CommandDispatchResponse,
  type ExecCommandDispatchResponse,
  hyphenatedSlashName,
  looksLikeSlashCommand,
  lookupSlashName,
  parseCommandDispatch,
  type ParsedSlashCommand,
  parseSlashCommand,
  type PrefillCommandDispatchResponse,
  registeredSlashKey,
  type SendCommandDispatchResponse,
  type SkillCommandDispatchResponse,
  SLASH_COMMAND_RE
} from './slash'
export * from './user-device'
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
