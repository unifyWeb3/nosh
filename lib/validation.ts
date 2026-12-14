import { z } from "zod";

export const phoneSchema = z
  .string()
  .trim()
  .min(7)
  .max(20)
  .transform((value) => value.replace(/[\s().-]/g, ""))
  .refine(
    (value) => /^(0[789]\d{9}|\+234[789]\d{9})$/.test(value),
    "Use a Nigerian mobile number, e.g. 08012345678."
  )
  .transform((value) => (value.startsWith("+234") ? `0${value.slice(4)}` : value));

export const orderCreateSchema = z.object({
  vendorSlug: z.string().trim().min(1).max(80),
  items: z
    .array(
      z.object({
        menuItemId: z.string().trim().min(1),
        quantity: z.number().int().min(1).max(20),
        modifierIds: z.array(z.string().trim().min(1)).max(6).default([]),
      })
    )
    .min(1)
    .max(20),
  customerName: z.string().trim().min(2).max(80),
  customerPhone: phoneSchema,
  customerEmail: z.string().trim().email().max(140),
  pickupSlot: z.string().trim().min(2).max(40),
  specialInstructions: z.string().trim().max(240).optional(),
  collectorName: z.string().trim().min(2).max(60).optional(),
  idempotencyKey: z.string().trim().min(8).max(100).optional(),
  fulfilment: z.enum(["PICKUP", "DELIVERY"]).default("PICKUP"),
  deliveryZoneId: z.string().trim().min(1).max(80).optional(),
  deliveryLandmark: z.string().trim().min(3).max(160).optional(),
});

export const ratingSchema = z.object({
  stars: z.number().int().min(1).max(5),
  comment: z.string().trim().max(280).optional(),
});

export const modifierCreateSchema = z.object({
  name: z.string().trim().min(2).max(60),
  priceKobo: z.number().int().min(0).max(10_000_000).default(0),
});

export const adminLoginSchema = z.object({
  password: z.string().min(1).max(200),
});

export const staffLoginSchema = z.object({
  phone: phoneSchema,
  pin: z.string().regex(/^\d{6}$/, "PIN must be 6 digits."),
});

export const staffCreateSchema = z.object({
  name: z.string().trim().min(2).max(80),
  phone: phoneSchema,
  pin: z.string().regex(/^\d{6}$/, "PIN must be 6 digits."),
  role: z.enum(["OWNER", "STAFF"]).default("STAFF"),
  vendorIds: z.array(z.string().trim().min(1)).min(1).max(20),
});

export const staffUpdateSchema = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  pin: z.string().regex(/^\d{6}$/, "PIN must be 6 digits.").optional(),
  role: z.enum(["OWNER", "STAFF"]).optional(),
  vendorIds: z.array(z.string().trim().min(1)).min(1).max(20).optional(),
});

const optionalEmailSchema = z
  .union([z.literal(""), z.string().trim().email().max(140)])
  .optional();

const orderReferencesSchema = z
  .array(z.string().trim().min(4).max(60))
  .max(30)
  .optional();

export const studentRegisterSchema = z.object({
  name: z.string().trim().min(2).max(80),
  phone: phoneSchema,
  pin: z.string().regex(/^\d{6}$/, "PIN must be 6 digits."),
  email: optionalEmailSchema,
  orderReferences: orderReferencesSchema,
});

export const studentLoginSchema = z.object({
  phone: phoneSchema,
  pin: z.string().regex(/^\d{6}$/, "PIN must be 6 digits."),
  orderReferences: orderReferencesSchema,
});

export const studentProfileSchema = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  email: optionalEmailSchema,
});

export const studentSpotSchema = z.object({
  label: z.string().trim().min(2).max(40),
  hall: z.string().trim().min(2).max(80),
  detail: z.string().trim().min(2).max(100),
});

export const vendorSwitchSchema = z.object({
  vendorId: z.string().trim().min(1),
});

export const vendorActionSchema = z.object({
  action: z.enum(["accept", "reject", "ready"]),
  reason: z.string().trim().max(300).optional(),
});

export const vendorCollectSchema = z.object({
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[2-9A-HJ-NP-Z]{6}$/, "Pickup codes are 6 characters."),
});

export const vendorSettingsSchema = z.object({
  isOpen: z.boolean(),
});

export const vendorCreateSchema = z.object({
  name: z.string().trim().min(2).max(80),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Use lowercase letters, numbers and dashes.")
    .min(2)
    .max(50)
    .optional(),
  location: z.string().trim().min(3).max(140),
  kind: z.enum(["KITCHEN", "TRANSPORT"]).default("KITCHEN"),
  prepMinutes: z.number().int().min(1).max(180).default(15),
  pin: z.string().regex(/^\d{6}$/, "PIN must be 6 digits."),
  payoutBankCode: z.string().trim().min(2).max(12).optional(),
  payoutAccountNumber: z.string().trim().regex(/^\d{10}$/).optional(),
  payoutAccountName: z.string().trim().max(120).optional(),
  splitReferenceCode: z.string().trim().max(80).optional(),
  menu: z
    .array(
      z.object({
        name: z.string().trim().min(2).max(80),
        description: z.string().trim().max(200).optional(),
        category: z.string().trim().min(1).max(40).optional(),
        priceKobo: z.number().int().min(100).max(10_000_000),
      })
    )
    .max(20)
    .optional(),
});

export const vendorUpdateSchema = z.object({
  isOpen: z.boolean().optional(),
  prepMinutes: z.number().int().min(1).max(180).optional(),
  opensAtMinutes: z.number().int().min(0).max(1439).nullable().optional(),
  closesAtMinutes: z.number().int().min(0).max(1439).nullable().optional(),
  pin: z.string().regex(/^\d{6}$/).optional(),
  payoutBankCode: z.string().trim().min(2).max(12).optional(),
  payoutAccountNumber: z.string().trim().regex(/^\d{10}$/).optional(),
  payoutAccountName: z.string().trim().max(120).optional(),
  splitReferenceCode: z.string().trim().max(80).nullable().optional(),
  nameCheckVerified: z.boolean().optional(),
});

export const menuCreateSchema = z.object({
  name: z.string().trim().min(2).max(80),
  description: z.string().trim().max(200).optional(),
  category: z.string().trim().min(1).max(40).default("Mains"),
  imageUrl: z.string().trim().url().max(500).nullable().optional(),
  priceKobo: z.number().int().min(100).max(10_000_000),
  available: z.boolean().default(true),
  sortOrder: z.number().int().min(0).max(1000).default(0),
});

export const menuUpdateSchema = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  description: z.string().trim().max(200).nullable().optional(),
  category: z.string().trim().min(1).max(40).optional(),
  imageUrl: z.string().trim().url().max(500).nullable().optional(),
  priceKobo: z.number().int().min(100).max(10_000_000).optional(),
  available: z.boolean().optional(),
  sortOrder: z.number().int().min(0).max(1000).optional(),
});

export const nameCheckSchema = z.object({
  bankCode: z.string().trim().min(2).max(12),
  accountNumber: z.string().trim().regex(/^\d{10}$/),
  accountName: z.string().trim().max(120).optional(),
});

export const refundSchema = z.object({
  reason: z.string().trim().max(300).optional(),
});

export const settingsSchema = z.object({
  platformFeeKobo: z.number().int().min(0).max(1_000_000),
});

export const adminVendorListQuery = z.object({
  status: z.string().optional(),
});

export const riderLoginSchema = z.object({
  phone: phoneSchema,
  pin: z.string().regex(/^\d{6}$/, "PIN must be 6 digits."),
});

export const riderCodeSchema = z.object({
  code: z.string().trim().min(1).max(12),
});

export const deliveryChoiceSchema = z.object({
  choice: z.enum(["PICKUP", "WAIT"]),
});

export const deliveryZoneCreateSchema = z.object({
  vendorId: z.string().trim().min(1).nullable().optional(),
  name: z.string().trim().min(2).max(60),
  feeKobo: z.number().int().min(0).max(2_000_000),
  active: z.boolean().optional(),
  sortOrder: z.number().int().min(0).max(999).optional(),
});

export const deliveryZoneUpdateSchema = z.object({
  name: z.string().trim().min(2).max(60).optional(),
  feeKobo: z.number().int().min(0).max(2_000_000).optional(),
  active: z.boolean().optional(),
  sortOrder: z.number().int().min(0).max(999).optional(),
});

export const riderCreateSchema = z.object({
  name: z.string().trim().min(2).max(80),
  phone: phoneSchema,
  pin: z.string().regex(/^\d{6}$/, "PIN must be 6 digits."),
  approved: z.boolean().optional(),
  bankCode: z.string().trim().min(2).max(10).optional(),
  accountNumber: z.string().trim().regex(/^\d{10}$/).optional(),
  accountName: z.string().trim().min(2).max(120).optional(),
});

export const riderUpdateSchema = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  approved: z.boolean().optional(),
  pin: z.string().regex(/^\d{6}$/, "PIN must be 6 digits.").optional(),
  bankCode: z.string().trim().min(2).max(10).nullable().optional(),
  accountNumber: z.string().trim().regex(/^\d{10}$/).nullable().optional(),
  accountName: z.string().trim().min(2).max(120).nullable().optional(),
});

export const failDeliverySchema = z.object({
  reason: z.string().trim().max(300).optional(),
});
