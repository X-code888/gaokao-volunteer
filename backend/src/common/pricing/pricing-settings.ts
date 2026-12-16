export interface PricingSettings {
  defaultPriceCents: number;
  minPriceCents: number;
}

const DEFAULT_PRICE_KEY = 'score_profile_default_price_cents';
const MIN_PRICE_KEY = 'score_profile_min_price_cents';

function moneyEnv(name: string, fallback: number): number {
  const value = Number(process.env[name]);
  return Number.isInteger(value) && value >= 0 ? value : fallback;
}

function fallbackPricing(): PricingSettings {
  const defaultPriceCents = moneyEnv('DEFAULT_SCORE_PROFILE_PRICE_CENTS', 9900);
  const minPriceCents = moneyEnv('MIN_SCORE_PROFILE_PRICE_CENTS', defaultPriceCents);
  return { defaultPriceCents, minPriceCents };
}

export async function ensurePricingSettingsTable(prisma: any): Promise<void> {
  await prisma.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS system_settings (
    id INT AUTO_INCREMENT PRIMARY KEY,
    settingKey VARCHAR(80) NOT NULL UNIQUE,
    settingValue VARCHAR(500) NOT NULL,
    note VARCHAR(300) NULL,
    createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updatedAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
}

export async function readPricingSettings(prisma: any): Promise<PricingSettings> {
  const fallback = fallbackPricing();
  try {
    await ensurePricingSettingsTable(prisma);
    const rows = await prisma.$queryRawUnsafe(
      'SELECT settingKey, settingValue FROM system_settings WHERE settingKey IN (?, ?)', DEFAULT_PRICE_KEY, MIN_PRICE_KEY,
    ) as Array<{ settingKey: string; settingValue: string }>;
    const values = new Map(rows.map((row) => [row.settingKey, Number(row.settingValue)]));
    const defaultPriceCents = Number.isInteger(values.get(DEFAULT_PRICE_KEY)) && Number(values.get(DEFAULT_PRICE_KEY)) >= 0 ? Number(values.get(DEFAULT_PRICE_KEY)) : fallback.defaultPriceCents;
    const minPriceCents = Number.isInteger(values.get(MIN_PRICE_KEY)) && Number(values.get(MIN_PRICE_KEY)) >= 0 ? Number(values.get(MIN_PRICE_KEY)) : fallback.minPriceCents;
    return { defaultPriceCents, minPriceCents };
  } catch {
    return fallback;
  }
}

export async function writePricingSettings(prisma: any, settings: PricingSettings): Promise<PricingSettings> {
  await ensurePricingSettingsTable(prisma);
  await prisma.$executeRawUnsafe(
    `INSERT INTO system_settings (settingKey, settingValue, note, createdAt, updatedAt) VALUES
      (?, ?, 'Global score profile public price, cents', NOW(), NOW()),
      (?, ?, 'Global minimum transaction price, cents', NOW(), NOW())
     ON DUPLICATE KEY UPDATE settingValue = VALUES(settingValue), note = VALUES(note), updatedAt = NOW()`,
    DEFAULT_PRICE_KEY, String(settings.defaultPriceCents), MIN_PRICE_KEY, String(settings.minPriceCents),
  );
  return readPricingSettings(prisma);
}
