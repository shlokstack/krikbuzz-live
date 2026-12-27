// Every setting comes from the environment, so no secret is ever in the code.
export function loadConfig(env = process.env) {
  return {
    port: Number(env.PORT || 3000),
    databaseUrl: env.DATABASE_URL || '',
    dataDir: env.DATA_DIR ?? 'data',
    redisUrl: env.REDIS_URL || '',
    jwtSecret: env.JWT_SECRET || '',
    adminEmail: (env.ADMIN_EMAIL || '').toLowerCase(),
    adminPassword: env.ADMIN_PASSWORD || '',
    ballMs: Number(env.BALL_MS || 2500),
    runSimulator: env.RUN_SIMULATOR !== 'false',
    // Stop bowling after this many minutes with no visitors, to spare the free database. 0 turns it off.
    idlePauseMinutes: Number(env.IDLE_PAUSE_MINUTES ?? 15),
    groqKey: env.GROQ_API_KEY || '',
    geminiKey: env.GEMINI_API_KEY || '',
    llmModel: env.LLM_MODEL || '',
    pushContact: env.PUSH_CONTACT || 'mailto:admin@example.com',
  };
}
