import { z } from 'zod';

export const NodeKeySchema = z.enum(['tv', 'tomada', 'bocal']);
export type NodeKey = z.infer<typeof NodeKeySchema>;

export const TransportModeSchema = z.enum(['ble', 'wifi', 'api']);
export type TransportMode = z.infer<typeof TransportModeSchema>;

export const CommandSourceSchema = z.enum(['web', 'sara', 'scene', 'api']);
export type CommandSource = z.infer<typeof CommandSourceSchema>;

export const CentralStatusSchema = z.object({
  ok: z.boolean(),
  role: z.string().optional(),
  name: z.string().optional(),
  mac: z.string().optional(),
  macBytes: z.string().optional(),
  ip: z.string().optional(),
  apMode: z.boolean().optional(),
  channel: z.number().optional(),
  uptimeSec: z.number().optional(),
  peerCount: z.number().optional(),
});
export type CentralStatus = z.infer<typeof CentralStatusSchema>;

export const EspNowPeerSchema = z.object({
  mac: z.string(),
  macBytes: z.string().optional(),
  role: z.string(),
  name: z.string(),
  status: z.string().optional().default(''),
  ageSec: z.number().optional().default(0),
  proto: z.number().optional().default(1),
  online: z.boolean().optional().default(true),
  lastAckMs: z.number().optional().default(0),
});
export type EspNowPeer = z.infer<typeof EspNowPeerSchema>;

export const CentralPeersResponseSchema = z.object({
  ok: z.boolean(),
  self: z
    .object({
      mac: z.string(),
      macBytes: z.string().optional(),
      role: z.string(),
      name: z.string(),
      channel: z.number().optional(),
      status: z.string().optional(),
    })
    .optional(),
  peers: z.array(EspNowPeerSchema).default([]),
});
export type CentralPeersResponse = z.infer<typeof CentralPeersResponseSchema>;

export const TvStatusSchema = z.object({
  ok: z.boolean().optional(),
  powerOn: z.boolean().optional(),
  powerKnown: z.boolean().optional(),
  powerState: z.enum(['on', 'off', 'unknown']).optional(),
  profile: z.number().optional(),
  necSub: z.number().optional(),
  profileName: z.string().optional(),
  lastSignal: z.string().optional(),
  ip: z.string().optional(),
  mac: z.string().optional(),
});
export type TvStatus = z.infer<typeof TvStatusSchema>;

export const BuzzerStatusSchema = z.object({
  ok: z.boolean().optional(),
  playing: z.boolean().default(false),
  id: z.string().optional().default(''),
  title: z.string().optional().default(''),
  subtitle: z.string().optional().default(''),
});
export type BuzzerStatus = z.infer<typeof BuzzerStatusSchema>;

export const TomadaStateSchema = z.enum([
  'OFF',
  'MANUAL_ON',
  'PRINTING',
  'POST_CALIBRATION',
  'COOLDOWN',
  'FINISHED',
]);
export type TomadaStateCode = z.infer<typeof TomadaStateSchema>;

export const TomadaStatusSchema = z.object({
  ok: z.boolean().optional(),
  on: z.boolean().default(false),
  state: TomadaStateSchema.default('OFF'),
  stateLabel: z.string().optional().default('Desligada'),
  remainingSec: z.number().optional().default(0),
  remainingMs: z.number().optional().default(0),
  stageTotalSec: z.number().optional().default(0),
  mac: z.string().optional(),
  ip: z.string().optional(),
});
export type TomadaStatus = z.infer<typeof TomadaStatusSchema>;

export const BocalStatusSchema = z.object({
  ok: z.boolean().optional(),
  on: z.boolean().default(false),
  timerActive: z.boolean().default(false),
  remainingSec: z.number().default(0),
  mac: z.string().optional(),
  ip: z.string().optional(),
});
export type BocalStatus = z.infer<typeof BocalStatusSchema>;

export const SceneStepSchema = z.object({
  nodeKey: NodeKeySchema,
  command: z.string().min(1),
});
export type SceneStep = z.infer<typeof SceneStepSchema>;

export const SceneSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  description: z.string().default(''),
  steps: z.array(SceneStepSchema).min(1),
});
export type SceneDefinition = z.infer<typeof SceneSchema>;

export const NodeCommandRequestSchema = z.object({
  cmd: z.string().min(1).max(180),
  source: CommandSourceSchema.optional().default('web'),
});
export type NodeCommandRequest = z.infer<typeof NodeCommandRequestSchema>;

export const CommandLogEntrySchema = z.object({
  id: z.number(),
  source: z.string(),
  nodeKey: z.string(),
  command: z.string(),
  ok: z.boolean(),
  replyJson: z.string().nullable().optional(),
  createdAt: z.string(),
});
export type CommandLogEntry = z.infer<typeof CommandLogEntrySchema>;

export interface SafePrinterCycle {
  printSec: number;
  marginSec: number;
  postCalibSec: number;
  cooldownSec: number;
  totalSec: number;
  summary: string;
}

export interface PrinterDurationPreset {
  id: 'bench' | '30m' | '1h' | '2h' | '4h';
  label: string;
  printSec: number;
  hint: string;
}

export interface BuzzerSongMeta {
  id: string;
  title: string;
  subtitle: string;
}

export const WsEventSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('command_executed'),
    entry: CommandLogEntrySchema,
  }),
  z.object({
    type: z.literal('peers_updated'),
    peers: z.array(EspNowPeerSchema),
  }),
  z.object({
    type: z.literal('scene_executed'),
    sceneId: z.string(),
    applied: z.number(),
    total: z.number(),
  }),
]);
export type WsEvent = z.infer<typeof WsEventSchema>;
