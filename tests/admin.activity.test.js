const express = require('express');
const request = require('supertest');
const registerAdminRoutes = require('../routes/admin');

function createApp(role, scope = {}) {
  const db = { query: jest.fn().mockResolvedValue({ rows: [] }) };
  const app = express();
  const auth = (req, res, next) => {
    req.user = { id: 1, role, empresa_id: scope.empresa_id, escola_id: scope.escola_id };
    next();
  };
  const permitir = (...roles) => (req, res, next) => {
    if (req.user.role === 'formulavest_master' || roles.includes(req.user.role)) return next();
    return res.status(403).json({ error: 'Sem permissao' });
  };
  registerAdminRoutes(app, { auth, bcrypt: {}, db, enviarEmail: jest.fn(), permitir });
  return { app, db };
}

describe('atividade recente do painel administrativo', () => {
  test('limita o coordenador à própria escola', async () => {
    const { app, db } = createApp('coordenador', { escola_id: 12, empresa_id: 3 });
    const response = await request(app).get('/admin/atividade');

    expect(response.status).toBe(200);
    expect(db.query.mock.calls[0][0]).toContain('escola_id = $1');
    expect(db.query.mock.calls[0][1]).toEqual([12, 8]);
  });

  test('limita o administrador da empresa à própria empresa', async () => {
    const { app, db } = createApp('empresa_admin', { empresa_id: 7 });
    const response = await request(app).get('/admin/atividade');

    expect(response.status).toBe(200);
    expect(db.query.mock.calls[0][0]).toContain('empresa_id = $1');
    expect(db.query.mock.calls[0][1]).toEqual([7, 8]);
  });

  test('nega a rota para o perfil de aluno', async () => {
    const { app, db } = createApp('aluno');
    const response = await request(app).get('/admin/atividade');

    expect(response.status).toBe(403);
    expect(db.query).not.toHaveBeenCalled();
  });
});
