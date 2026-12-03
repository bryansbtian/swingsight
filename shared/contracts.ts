import { z } from 'zod';

export const credentialsSchema = z
  .object({
    email: z
      .email()
      .max(254)
      .transform((value) => value.toLowerCase()),
    password: z.string().min(12).max(128),
  })
  .strict();
export const registrationSchema = credentialsSchema.extend({
  name: z.string().trim().min(1).max(80),
});
export const roiSchema = z
  .object({
    x: z.number().min(0).max(1),
    y: z.number().min(0).max(1),
    radius: z.number().min(0.01).max(0.2),
  })
  .strict();
export const uploadSchema = z
  .object({
    clubId: z.string().regex(/^[a-z0-9-]{1,30}$/),
    roi: roiSchema.nullable().default(null),
  })
  .strict();
export const shotQuerySchema = z
  .object({
    club: z
      .string()
      .regex(/^[a-z0-9-]{1,30}$/)
      .optional(),
    from: z.iso.date().optional(),
    to: z.iso.date().optional(),
    page: z.coerce.number().int().min(1).max(10000).default(1),
  })
  .strict()
  .refine((query) => !query.from || !query.to || query.from <= query.to, {
    message: 'The start date must be before the end date.',
  });
export const pointSchema = z.object({ x: z.number().min(0).max(1), y: z.number().min(0).max(1) });
export const phaseSchema = z.object({
  name: z.enum(['Address', 'Backswing', 'Transition', 'Downswing', 'Impact', 'Follow-Through']),
  time: z.number().nonnegative(),
});
export const predictionSchema = z
  .object({
    status: z.enum([
      'available',
      'model_unavailable',
      'insufficient_features',
      'out_of_distribution',
    ]),
    carryYards: z.number().positive().nullable(),
    modelVersion: z.string().min(1).nullable(),
    interval: z
      .object({
        lower: z.number().nonnegative(),
        upper: z.number().positive(),
        coverage: z.number().positive().max(1),
      })
      .nullable(),
    reason: z.string(),
  })
  .superRefine((prediction, context) => {
    if (prediction.status === 'available') {
      if (prediction.carryYards === null || prediction.modelVersion === null) {
        context.addIssue({
          code: 'custom',
          message: 'An available prediction requires a distance and model version.',
        });
      }
    } else if (prediction.carryYards !== null || prediction.interval !== null) {
      context.addIssue({
        code: 'custom',
        message: 'Unavailable predictions must not contain an estimate or interval.',
      });
    }
    if (prediction.interval && prediction.carryYards !== null) {
      if (
        prediction.interval.lower > prediction.carryYards ||
        prediction.interval.upper < prediction.carryYards
      ) {
        context.addIssue({
          code: 'custom',
          message: 'The prediction interval must contain the estimate.',
        });
      }
    }
  });
export const resultSchema = z.object({
  schemaVersion: z.literal(1),
  video: z.object({
    fps: z.number().positive(),
    duration: z.number().positive(),
    width: z.number().positive(),
    height: z.number().positive(),
  }),
  warnings: z.array(z.string().max(500)),
  pose: z.object({
    coverage: z.number().min(0).max(1),
    frames: z
      .array(
        z.object({
          time: z.number().nonnegative(),
          points: z.array(pointSchema.extend({ visibility: z.number().min(0).max(1) })),
        }),
      )
      .max(2400),
  }),
  phases: z.array(phaseSchema).max(6),
  measurements: z.object({
    tempo: z.number().positive().nullable(),
    backswingSeconds: z.number().positive().nullable(),
    downswingSeconds: z.number().positive().nullable(),
    shoulderRotationProxy: z.number().nonnegative().nullable(),
    hipRotationProxy: z.number().nonnegative().nullable(),
    wristSpeedBodyLengthsPerSecond: z.number().nonnegative().nullable(),
    leadElbowAngle: z.number().min(0).max(180).nullable(),
  }),
  ball: z.object({
    status: z.enum(['tracked', 'insufficient', 'not_requested']),
    confidence: z.number().min(0).max(1),
    reason: z.string(),
    points: z.array(pointSchema.extend({ time: z.number().nonnegative() })).max(10000),
    imagePlaneAngleDegrees: z.number().nullable(),
  }),
  prediction: predictionSchema,
});
export type AnalysisResult = z.infer<typeof resultSchema>;
export type Roi = z.infer<typeof roiSchema>;
export interface User {
  id: string;
  name: string;
  email: string;
}
export interface Club {
  id: string;
  name: string;
}
export type ShotStatus = 'queued' | 'processing' | 'completed' | 'failed';
export interface Shot {
  id: string;
  clubId: string;
  clubName: string;
  sessionId: string;
  createdAt: string;
  status: ShotStatus;
  stage: string;
  error: string | null;
  result: AnalysisResult | null;
  videoAvailable: boolean;
}
export interface ShotPage {
  shots: ShotSummary[];
  total: number;
  page: number;
}
export type ShotSummary = Omit<Shot, 'result'> & { carryYards: number | null };
export interface Analytics {
  totalShots: number;
  completedShots: number;
  sessions: number;
  predictedShots: number;
  averageCarry: number | null;
  carryStdDev: number | null;
  trends: { date: string; averageCarry: number; count: number }[];
}
