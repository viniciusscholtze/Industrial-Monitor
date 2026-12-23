// Os valores IM_* são fornecidos por scripts/lib/servicos.js.
module.exports = {
  uiHost: process.env.IM_ENDERECO,
  uiPort: Number(process.env.IM_PORTA),
  flowFile: 'flows.json',
  flowFilePretty: true,
  credentialSecret: process.env.IM_NODERED_CHAVE,
  adminAuth: {
    type: 'credentials',
    users: [{ username: 'admin', password: process.env.IM_NODERED_HASH, permissions: '*' }],
  },
  telemetry: { enabled: false, updateNotification: false },
  lang: 'pt-BR',
  editorTheme: { tours: false, page: { title: 'Industrial Monitor: aquisição' } },
  logging: { console: { level: 'info', metrics: false, audit: false } },
};
