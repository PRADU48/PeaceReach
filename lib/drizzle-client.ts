import { pool } from "./db";
import { randomUUID } from "crypto";
import { PoolClient } from "pg";
import {
  UserRow,
  SmtpAccountRow,
  CampaignRow,
  RecipientRow,
  EmailJobRow,
  EmailLogRow,
  TemplateRow,
  SystemEventRow,
  PaymentSessionRow,
  PaymentRow
} from "./shared-types";

function rowOrNull<T>(result: { rows?: T[] } | null | undefined): T | null {
	return result?.rows?.[0] ?? null;
}

function ensureIdAndTimes(data: Record<string, unknown>, addUpdatedAt = false): Record<string, unknown> {
	const next = { ...data };
	if (!next.id) next.id = randomUUID();
	if (!next.createdAt) next.createdAt = new Date().toISOString();
	if (addUpdatedAt && !next.updatedAt) next.updatedAt = new Date().toISOString();
	return next;
}

export interface DbClient {
	$connect(): Promise<void>;
	$disconnect(): Promise<void>;
	$queryRaw<T = any>(sql: TemplateStringsArray | string, ...params: unknown[]): Promise<T[]>;
	$transaction<T>(
		ops: (client: PoolClient) => Promise<T>,
		options?: { isolationLevel?: "ReadUncommitted" | "ReadCommitted" | "RepeatableRead" | "Serializable" }
	): Promise<T>;
	$transaction<T>(
		ops: Array<((client: PoolClient) => Promise<T>) | Promise<T> | Promise<any>>,
		options?: { isolationLevel?: "ReadUncommitted" | "ReadCommitted" | "RepeatableRead" | "Serializable" }
	): Promise<T[]>;
	user: {
		findUnique(opts: { where: { email?: string; id?: string }; select?: Record<string, boolean> }): Promise<UserRow | null>;
		create(opts: { data: Partial<UserRow> }): Promise<UserRow | null>;
		update(opts: { where: { id: string }; data: Partial<UserRow> }): Promise<UserRow | null>;
		adminSearch(opts: { query?: string; take?: number }): Promise<UserRow[]>;
	};
	template: {
		findFirst(opts: { where: { id?: string; userId?: string } }): Promise<TemplateRow | null>;
		createMany(opts: { data: Partial<TemplateRow>[] }): Promise<{ count: number }>;
		findMany(opts?: { where?: { userId?: string }; orderBy?: Record<string, "asc" | "desc">[] }): Promise<TemplateRow[]>;
		create(opts: { data: Partial<TemplateRow> }): Promise<TemplateRow | null>;
		delete(opts: { where: { id: string; userId?: string } }): Promise<Record<string, never>>;
	};
	campaign: {
		count(opts?: { where?: { userId?: string } }): Promise<number>;
		create(opts: { data: Partial<CampaignRow> & { recipients?: { create: Partial<RecipientRow>[] }; followUps?: { create: any[] } } }): Promise<CampaignRow | null>;
		findFirst(opts: { where: { id: string; userId?: string }; include?: { recipients?: boolean; followUps?: boolean } }): Promise<any>;
		findMany(opts?: { where?: { userId?: string }; take?: number; select?: Record<string, any>; orderBy?: Record<string, "asc" | "desc">[] }): Promise<any[]>;
		update(opts: { where: { id: string }; data: Partial<CampaignRow> }): Promise<CampaignRow | null>;
	};
	emailJob: {
		count(opts?: { where?: { campaignId?: string; userId?: string; status?: string | { in: string[] } | { in?: string[] }; sendAt?: { lte: Date | string } } }): Promise<number>;
		deleteMany(opts?: { where?: { campaignId?: string; status?: string | { in: string[] } | { in?: string[] } } }): Promise<{ count: number }>;
		createMany(opts: { data: Partial<EmailJobRow>[] }): Promise<{ count: number }>;
		update(opts: { where: { id: string }; data: Partial<EmailJobRow> }): Promise<EmailJobRow | null>;
		findMany(opts?: { where?: { campaignId?: string; userId?: string; status?: string; sendAt?: { lte: Date | string } }; orderBy?: { sendAt?: "asc" | "desc" } | { sendAt?: "asc" | "desc" }[]; take?: number; include?: { recipient?: boolean } }): Promise<any[]>;
	};
	emailLog: {
		count(opts?: { where?: { campaignId?: string; userId?: string; status?: string; createdAt?: { gte: Date | string } } }): Promise<number>;
		create(opts: { data: Partial<EmailLogRow> }): Promise<EmailLogRow | null>;
		findMany(opts?: { where?: { campaignId?: string; userId?: string }; take?: number; orderBy?: Record<string, "asc" | "desc">[] }): Promise<EmailLogRow[]>;
		groupBy(opts: { by: string[]; where: { campaignId?: string | { in: string[] } } }): Promise<any[]>;
	};
	recipient: {
		findMany(opts?: { where?: { campaignId?: string } }): Promise<RecipientRow[]>;
		update(opts: { where: { id: string }; data: Partial<RecipientRow> }): Promise<RecipientRow | null>;
	};
	followUp: {
		findMany(opts?: { where?: { campaignId?: string } }): Promise<any[]>;
	};
	smtpAccount: {
		findUnique(opts: { where: { id?: string; userId?: string } }): Promise<SmtpAccountRow | null>;
		findMany(opts?: { where?: { userId?: string }; orderBy?: Record<string, "asc" | "desc"> }): Promise<SmtpAccountRow[]>;
		upsert(opts: { where: { id?: string; userId?: string; fromEmail?: string }; create: Partial<SmtpAccountRow>; update: Partial<SmtpAccountRow> }): Promise<SmtpAccountRow | null>;
		delete(opts: { where: { id?: string; userId?: string } }): Promise<Record<string, never>>;
	};
	paymentSession: {
		create(opts: { data: Partial<PaymentSessionRow> }): Promise<PaymentSessionRow | null>;
		findUnique(opts: { where: { id?: string; razorpayOrderId?: string } }): Promise<PaymentSessionRow | null>;
		update(opts: { where: { id: string }; data: Partial<PaymentSessionRow> }): Promise<PaymentSessionRow | null>;
		updateMany(opts: { where: Record<string, any>; data: Partial<PaymentSessionRow> }): Promise<{ count: number }>;
		deleteMany(opts?: { where?: Record<string, any> }): Promise<{ count: number }>;
	};
	payment: {
		create(opts: { data: Partial<PaymentRow> }): Promise<PaymentRow | null>;
		findMany(opts?: { where?: { userId?: string; status?: string; planId?: { not: null } | string }; orderBy?: Record<string, "asc" | "desc">; select?: Record<string, boolean> }): Promise<PaymentRow[]>;
		deleteMany(opts?: { where?: Record<string, any> }): Promise<{ count: number }>;
		findFirst(opts: { where: { id?: string; razorpayPaymentId?: string; razorpayOrderId?: string; userId?: string; status?: string; planId?: { not: null } | string }; orderBy?: { createdAt?: "asc" | "desc" } }): Promise<PaymentRow | null>;
		upsert(opts: { where: { id?: string; razorpayPaymentId?: string }; create: Partial<PaymentRow>; update: Partial<PaymentRow> }): Promise<PaymentRow | null>;
		updateMany(opts: { where: Record<string, any>; data: Partial<PaymentRow> }): Promise<{ count: number }>;
	};
	systemEvent: {
		create(opts: { data: Partial<SystemEventRow> }): Promise<SystemEventRow | null>;
		findMany(opts?: { where?: { eventType?: string; userId?: string; createdAt?: { gte: Date | string } }; take?: number }): Promise<SystemEventRow[]>;
	};
}

export const dbClient: DbClient = {
	$connect: async () => {
		// pool connects lazily in pg; nothing required
	},
	$disconnect: async () => {
		try {
			await pool.end();
		} catch {
			/* ignore */
		}
	},
	$queryRaw: async <T = any>(sql: TemplateStringsArray | string, ...params: unknown[]): Promise<T[]> => {
		if (typeof sql === "string") {
			const res = await pool.query(sql, params);
			return (res?.rows ?? res) as T[];
		}
		// template literal -> parameterized SQL ($1, $2, ...)
		const parts = sql as TemplateStringsArray;
		let text = "";
		for (let i = 0; i < parts.length; i += 1) {
			text += parts[i];
			if (i < params.length) {
				text += `$${i + 1}`;
			}
		}
		const res = await pool.query(text, params);
		return (res?.rows ?? res) as T[];
	},
	$transaction: async <T>(ops: any, options?: { isolationLevel?: string }): Promise<any> => {
		const getIsolationLevelSql = (level?: string): string => {
			if (!level) return "";
			const upper = level.toUpperCase();
			if (upper === "READUNCOMMITTED" || upper === "READ UNCOMMITTED") return " ISOLATION LEVEL READ UNCOMMITTED";
			if (upper === "READCOMMITTED" || upper === "READ COMMITTED") return " ISOLATION LEVEL READ COMMITTED";
			if (upper === "REPEATABLEREAD" || upper === "REPEATABLE READ") return " ISOLATION LEVEL REPEATABLE READ";
			if (upper === "SERIALIZABLE") return " ISOLATION LEVEL SERIALIZABLE";
			return "";
		};

		const isoSql = getIsolationLevelSql(options?.isolationLevel);
		if (typeof ops === "function") {
			const client = await pool.connect();
			try {
				await client.query(`BEGIN${isoSql}`);
				const result = await ops(client);
				await client.query("COMMIT");
				return result;
			} catch (err) {
				await client.query("ROLLBACK");
				throw err;
			} finally {
				client.release();
			}
		}

		if (Array.isArray(ops)) {
			if (ops.length > 0 && typeof ops[0] === "function") {
				const client = await pool.connect();
				try {
					await client.query(`BEGIN${isoSql}`);
					const results: T[] = [];
					for (const fn of ops) {
						if (typeof fn === "function") {
							results.push(await fn(client));
						}
					}
					await client.query("COMMIT");
					return results;
				} catch (err) {
					await client.query("ROLLBACK");
					throw err;
				} finally {
					client.release();
				}
			}

			// If ops are promises (already-started), just await them sequentially.
			const results: T[] = [];
			for (const p of ops) {
				if (typeof p === "function") {
					results.push(await (p as any)());
				} else {
					results.push(await p);
				}
			}
			return results;
		}

		return [];
	},
	user: {
		async findUnique(opts) {
			const where = opts?.where || {};
			if (where.email) {
				const res = await pool.query('SELECT * FROM "User" WHERE email = $1 LIMIT 1', [where.email]);
				return rowOrNull(res);
			}
			if (where.id) {
				const res = await pool.query('SELECT * FROM "User" WHERE id = $1 LIMIT 1', [where.id]);
				return rowOrNull(res);
			}
			return null;
		},
		async create(opts) {
			const data = ensureIdAndTimes(opts.data || {});
			const fields = Object.keys(data);
			const values = Object.values(data);
			const cols = fields.map((f) => `"${f}"`).join(",");
			const placeholders = fields.map((_, i) => `$${i + 1}`).join(",");
			const sql = `INSERT INTO "User" (${cols}) VALUES (${placeholders}) RETURNING *`;
			const res = await pool.query(sql, values);
			return rowOrNull(res);
		},
		async update(opts) {
			const where = opts?.where || {};
			const data = opts?.data || {};
			if (!where.id) throw new Error('Unsupported user update where clause');
			const fields = Object.keys(data);
			const values = Object.values(data);
			const set = fields.map((f, i) => `"${f}" = $${i + 1}`).join(', ');
			const sql = `UPDATE "User" SET ${set} WHERE id = $${fields.length + 1} RETURNING *`;
			const res = await pool.query(sql, [...values, where.id]);
			return rowOrNull(res);
		},
		async adminSearch(opts) {
			const query = opts.query || "";
			const take = opts.take || 50;
			
			if (!query.trim()) {
				const res = await pool.query('SELECT * FROM "User" ORDER BY "createdAt" DESC LIMIT $1', [take]);
				return res.rows;
			}

			const likeQuery = `%${query}%`;
			// Search by email, id. If name exists in User, could add here, but UserRow doesn't have name (maybe it's in a profile? Let's just search email and id for now)
			const res = await pool.query(
				'SELECT * FROM "User" WHERE email ILIKE $1 OR id ILIKE $1 ORDER BY "createdAt" DESC LIMIT $2',
				[likeQuery, take]
			);
			return res.rows;
		}
	},
	template: {
		async findFirst(opts) {
			const where = opts?.where || {};
			if (where.userId) {
				const res = await pool.query('SELECT * FROM "Template" WHERE "userId" = $1 ORDER BY "createdAt" ASC LIMIT 1', [where.userId]);
				return rowOrNull(res);
			}
			return null;
		},
		async createMany(opts) {
			const data = opts.data || [];
			if (data.length === 0) return { count: 0 };
			const client = await pool.connect();
			try {
				await client.query("BEGIN");
				for (const row0 of data) {
					const row = ensureIdAndTimes(row0, true);
					const fields = Object.keys(row);
					const values = Object.values(row);
					const cols = fields.map((f) => `"${f}"`).join(",");
					const placeholders = fields.map((_, i) => `$${i + 1}`).join(",");
					await client.query(`INSERT INTO "Template" (${cols}) VALUES (${placeholders})`, values);
				}
				await client.query("COMMIT");
				return { count: data.length };
			} catch (err) {
				await client.query("ROLLBACK");
				throw err;
			} finally {
				client.release();
			}
		},
		async findMany(opts) {
			const where = opts?.where || {};
			if (where.userId) {
				const res = await pool.query('SELECT * FROM "Template" WHERE "userId" = $1 ORDER BY "createdAt" DESC', [where.userId]);
				return res.rows;
			}
			const res = await pool.query('SELECT * FROM "Template"');
			return res.rows;
		},
		async create(opts) {
			const data = ensureIdAndTimes(opts.data || {}, true);
			const fields = Object.keys(data);
			const values = Object.values(data);
			const cols = fields.map((f) => `"${f}"`).join(",");
			const placeholders = fields.map((_, i) => `$${i + 1}`).join(",");
			const sql = `INSERT INTO "Template" (${cols}) VALUES (${placeholders}) RETURNING *`;
			const res = await pool.query(sql, values);
			return rowOrNull(res);
		},
		async delete(opts) {
			const id = opts?.where?.id;
			if (!id) return {};
			await pool.query('DELETE FROM "Template" WHERE id = $1', [id]);
			return {};
		}
	},
	campaign: {
		async count(opts) {
			const where = opts?.where || {};
			if (where.userId) {
				const res = await pool.query('SELECT COUNT(*)::int AS cnt FROM "Campaign" WHERE "userId" = $1', [where.userId]);
				return res.rows[0].cnt;
			}
			const res = await pool.query('SELECT COUNT(*)::int AS cnt FROM "Campaign"');
			return res.rows[0].cnt;
		},
		async create(opts) {
			const data = opts.data || {};
			const recipients = data.recipients?.create ?? [];
			const followUps = data.followUps?.create ?? [];
			const campaignData = ensureIdAndTimes(
				Object.fromEntries(Object.entries(data).filter(([k]) => k !== 'recipients' && k !== 'followUps')),
				true
			);
			const client = await pool.connect();
			try {
				await client.query("BEGIN");
				const fields = Object.keys(campaignData);
				const values = fields.map((k) => campaignData[k]);
				const cols = fields.map((f) => `"${f}"`).join(",");
				const placeholders = fields.map((_, i) => `$${i + 1}`).join(",");
				const sql = `INSERT INTO "Campaign" (${cols}) VALUES (${placeholders}) RETURNING *`;
				const res = await client.query(sql, values);
				const createdCampaign = rowOrNull(res);
				if (!createdCampaign) {
					throw new Error("Failed to create campaign");
				}

				const campaignId = createdCampaign.id;
				for (const r of recipients) {
					const colsR = ['id', 'campaignId','email','name','company','status','createdAt'];
					const valsR = [randomUUID(), campaignId, r.email, r.name, r.company, r.status ?? 'PENDING', new Date().toISOString()];
					const ph = valsR.map((_, i) => `$${i+1}`).join(',');
					await client.query(`INSERT INTO "Recipient" (${colsR.map(c=>`"${c}"`).join(',')}) VALUES (${ph})`, valsR);
				}

				for (const f of followUps) {
					const colsF = ['id', 'campaignId','step','delayDays','subject','message'];
					const valsF = [randomUUID(), campaignId, f.step, f.delayDays, f.subject, f.message];
					const ph = valsF.map((_, i) => `$${i+1}`).join(',');
					await client.query(`INSERT INTO "FollowUp" (${colsF.map(c=>`"${c}"`).join(',')}) VALUES (${ph})`, valsF);
				}

				await client.query("COMMIT");
				return createdCampaign;
			} catch (err) {
				await client.query("ROLLBACK");
				throw err;
			} finally {
				client.release();
			}
		},
		async findFirst(opts) {
			const where = opts?.where || {};
			if (where.id && where.userId) {
				const res = await pool.query('SELECT * FROM "Campaign" WHERE id = $1 AND "userId" = $2 LIMIT 1', [where.id, where.userId]);
				const base = rowOrNull(res);
				if (!base) return null;
				if (!opts?.include) return base;
				const [recipientsRes, followUpsRes] = await Promise.all([
					pool.query('SELECT * FROM "Recipient" WHERE "campaignId" = $1 ORDER BY "createdAt" ASC', [base.id]),
					pool.query('SELECT * FROM "FollowUp" WHERE "campaignId" = $1 ORDER BY "step" ASC', [base.id])
				]);
				return {
					...base,
					recipients: recipientsRes.rows,
					followUps: followUpsRes.rows
				};
			}
			if (where.id) {
				const res = await pool.query('SELECT * FROM "Campaign" WHERE id = $1 LIMIT 1', [where.id]);
				return rowOrNull(res);
			}
			return null;
		},
		async findMany(opts) {
			const where = opts?.where || {};
			if (where.userId) {
				let sql = 'SELECT c.*, COALESCE(r.rcount, 0)::int AS "recipientsCount", COALESCE(e.ecount, 0)::int AS "emailJobsCount" FROM "Campaign" c LEFT JOIN (SELECT "campaignId", COUNT(*) AS rcount FROM "Recipient" GROUP BY "campaignId") r ON r."campaignId" = c.id LEFT JOIN (SELECT "campaignId", COUNT(*) AS ecount FROM "EmailJob" GROUP BY "campaignId") e ON e."campaignId" = c.id WHERE c."userId" = $1 ORDER BY c."createdAt" DESC';
				if (typeof opts?.take === "number") {
					sql += ` LIMIT ${opts.take}`;
				}
				const res = await pool.query(sql, [where.userId]);
				if (opts?.select?._count) {
					return res.rows.map((row) => {
						const { recipientsCount, emailJobsCount, ...rest } = row;
						return {
							...rest,
							_count: {
								recipients: recipientsCount,
								emailJobs: emailJobsCount
							}
						};
					});
				}
				return res.rows.map((row) => {
					const { recipientsCount: _r, emailJobsCount: _e, ...rest } = row;
					return rest;
				});
			}
			const res = await pool.query('SELECT * FROM "Campaign"');
			return res.rows;
		},
		async update(opts) {
			const where = opts?.where || {};
			const data = opts?.data || {};
			if (!where.id) throw new Error('Unsupported update where clause');
			const fields = Object.keys(data);
			const values = Object.values(data);
			const set = fields.map((f, i) => `"${f}" = $${i + 1}`).join(', ');
			const sql = `UPDATE "Campaign" SET ${set} WHERE id = $${fields.length + 1} RETURNING *`;
			const res = await pool.query(sql, [...values, where.id]);
			return rowOrNull(res);
		}
	},
	emailJob: {
		async count(opts) {
			const where = opts?.where || {};
			const params: any[] = [];
			let sql = 'SELECT COUNT(*)::int AS cnt FROM "EmailJob" WHERE 1=1';
			if (where.campaignId) { params.push(where.campaignId); sql += ` AND "campaignId" = $${params.length}`; }
			if (where.userId) { params.push(where.userId); sql += ` AND "userId" = $${params.length}`; }
			if (where.status && typeof where.status === "object" && "in" in where.status && Array.isArray((where.status as any).in)) {
				const inner: string[] = [];
				for (const s of (where.status as any).in) {
					params.push(s);
					inner.push(`$${params.length}`);
				}
				sql += ` AND "status" IN (${inner.join(',')})`;
			} else if (where.status) { params.push(where.status); sql += ` AND "status" = $${params.length}`; }
			if (where.sendAt && typeof where.sendAt === "object" && "lte" in where.sendAt && (where.sendAt as any).lte) { params.push((where.sendAt as any).lte); sql += ` AND "sendAt" <= $${params.length}`; }
			const res = await pool.query(sql, params);
			return res.rows[0].cnt;
		},
		async deleteMany(opts) {
			const where = opts?.where || {};
			if (where.campaignId) {
				const params: any[] = [where.campaignId];
				let sql = 'DELETE FROM "EmailJob" WHERE "campaignId" = $1';
				if (where.status && typeof where.status === "object" && "in" in where.status && Array.isArray((where.status as any).in) && (where.status as any).in.length) {
					const placeholders = (where.status as any).in.map((_: any, index: number) => `$${params.length + index + 1}`);
					sql += ` AND "status" IN (${placeholders.join(',')})`;
					params.push(...(where.status as any).in);
				}
				await pool.query(sql, params);
				return { count: 0 };
			}
			return { count: 0 };
		},
		async createMany(opts) {
			const data = opts.data || [];
			if (data.length === 0) return { count: 0 };
			const client = await pool.connect();
			try {
				await client.query('BEGIN');
				for (const row0 of data) {
					const row = ensureIdAndTimes(row0, true);
					const fields = Object.keys(row);
					const values = Object.values(row);
					const cols = fields.map((f) => `"${f}"`).join(',');
					const placeholders = fields.map((_, i) => `$${i + 1}`).join(',');
					await client.query(`INSERT INTO "EmailJob" (${cols}) VALUES (${placeholders})`, values);
				}
				await client.query('COMMIT');
				return { count: data.length };
			} catch (err) {
				await client.query('ROLLBACK');
				throw err;
			} finally {
				client.release();
			}
		},
		async update(opts) {
			const where = opts?.where || {};
			const data = opts?.data || {};
			if (!where.id) throw new Error('Unsupported emailJob update where clause');
			const fields = Object.keys(data);
			const values = Object.values(data);
			const set = fields.map((f, i) => `"${f}" = $${i + 1}`).join(', ');
			const sql = `UPDATE "EmailJob" SET ${set} WHERE id = $${fields.length + 1} RETURNING *`;
			const res = await pool.query(sql, [...values, where.id]);
			return rowOrNull(res);
		},
		async findMany(opts) {
			const where = opts?.where || {};
			const params: any[] = [];
			let sql = 'SELECT * FROM "EmailJob" WHERE 1=1';
			if ((where as any).id && typeof (where as any).id === "object" && "in" in (where as any).id && Array.isArray(((where as any).id as any).in)) {
				const inner: string[] = [];
				for (const s of ((where as any).id as any).in) {
					params.push(s);
					inner.push(`$${params.length}`);
				}
				if (inner.length > 0) {
					sql += ` AND id IN (${inner.join(',')})`;
				} else {
					sql += ` AND 1=0`;
				}
			} else if ((where as any).id) { params.push((where as any).id); sql += ` AND id = $${params.length}`; }
			if (where.campaignId) { params.push(where.campaignId); sql += ` AND "campaignId" = $${params.length}`; }
			if (where.userId) { params.push(where.userId); sql += ` AND "userId" = $${params.length}`; }
			if (where.status) { params.push(where.status); sql += ` AND "status" = $${params.length}`; }
			if (where.sendAt && where.sendAt.lte) { params.push(where.sendAt.lte); sql += ` AND "sendAt" <= $${params.length}`; }
			if (opts?.orderBy) {
				sql += ' ORDER BY "sendAt" ASC, "step" ASC';
			}
			if (opts?.take) sql += ` LIMIT ${Number(opts.take)}`;
			const res = await pool.query(sql, params);

			if (opts?.include?.recipient && res.rows.length > 0) {
				const recipientIds = [...new Set(res.rows.map((r) => r.recipientId))];
				const placeholders = recipientIds.map((_, i) => `$${i + 1}`).join(',');
				const recipientsRes = await pool.query(
					`SELECT id, email, name, company FROM "Recipient" WHERE id IN (${placeholders})`,
					recipientIds
				);
				const recipientMap = new Map();
				for (const r of recipientsRes.rows) {
					recipientMap.set(r.id, { email: r.email, name: r.name, company: r.company });
				}
				return res.rows.map((row) => ({
					...row,
					recipient: recipientMap.get(row.recipientId) || null
				}));
			}

			return res.rows;
		}
	},
	emailLog: {
		async count(opts) {
			const where = opts?.where || {};
			const params: any[] = [];
			let sql = 'SELECT COUNT(*)::int AS cnt FROM "EmailLog" WHERE 1=1';
			if (where.campaignId) { params.push(where.campaignId); sql += ` AND "campaignId" = $${params.length}`; }
			if (where.userId) { params.push(where.userId); sql += ` AND "userId" = $${params.length}`; }
			if (where.status) { params.push(where.status); sql += ` AND "status" = $${params.length}`; }
			if (where.createdAt && where.createdAt.gte) { params.push(where.createdAt.gte); sql += ` AND "createdAt" >= $${params.length}`; }
			const res = await pool.query(sql, params);
			return res.rows[0].cnt;
		},
		async create(opts) {
			const data = ensureIdAndTimes(opts.data || {}, true);
			const fields = Object.keys(data);
			const values = Object.values(data);
			const cols = fields.map((f) => `"${f}"`).join(',');
			const placeholders = fields.map((_, i) => `$${i + 1}`).join(',');
			const sql = `INSERT INTO "EmailLog" (${cols}) VALUES (${placeholders}) RETURNING *`;
			const res = await pool.query(sql, values);
			return rowOrNull(res);
		},
		async findMany(opts) {
			const where = opts?.where || {};
			const params: any[] = [];
			let sql = 'SELECT * FROM "EmailLog" WHERE 1=1';
			if (where.campaignId) {
				params.push(where.campaignId);
				sql += ` AND "campaignId" = $${params.length}`;
			}
			sql += ' ORDER BY "createdAt" DESC';
			if (opts?.take) sql += ` LIMIT ${Number(opts.take)}`;
			const res = await pool.query(sql, params);
			return res.rows;
		},
		async groupBy(opts) {
			const by: string[] = opts?.by || [];
			const where = opts?.where || {};
			if (by.length === 1 && by[0] === 'status' && where.campaignId) {
				const res = await pool.query(
					'SELECT "status", COUNT(*)::int AS cnt FROM "EmailLog" WHERE "campaignId" = $1 GROUP BY "status"',
					[where.campaignId]
				);
				return res.rows.map((r) => ({ status: r.status, _count: r.cnt }));
			}
			if (by.length === 2 && by.includes('campaignId') && by.includes('status') && where.campaignId && typeof where.campaignId === 'object' && 'in' in where.campaignId) {
				const ids = (where.campaignId as any).in as string[];
				const placeholders = ids.map((_, i) => `$${i + 1}`).join(',');
				const res = await pool.query(
					`SELECT "campaignId", "status", COUNT(*)::int AS cnt FROM "EmailLog" WHERE "campaignId" IN (${placeholders}) GROUP BY "campaignId", "status"`,
					ids
				);
				return res.rows.map((r) => ({ campaignId: r.campaignId, status: r.status, _count: r.cnt }));
			}
			return [];
		}
	},
	recipient: {
		async findMany(opts) {
			const where = opts?.where || {};
			if (where.campaignId) {
				const res = await pool.query('SELECT * FROM "Recipient" WHERE "campaignId" = $1 ORDER BY "createdAt" ASC', [where.campaignId]);
				return res.rows;
			}
			return [];
		},
		async update(opts) {
			const where = opts?.where || {};
			const data = opts?.data || {};
			if (!where.id) throw new Error('Unsupported recipient update');
			const fields = Object.keys(data);
			const values = Object.values(data);
			const set = fields.map((f, i) => `"${f}" = $${i + 1}`).join(', ');
			const sql = `UPDATE "Recipient" SET ${set} WHERE id = $${fields.length + 1} RETURNING *`;
			const res = await pool.query(sql, [...values, where.id]);
			return rowOrNull(res);
		}
	},
	followUp: {
		async findMany(opts) {
			const where = opts?.where || {};
			if (where.campaignId) {
				const res = await pool.query('SELECT * FROM "FollowUp" WHERE "campaignId" = $1 ORDER BY "step" ASC', [where.campaignId]);
				return res.rows;
			}
			return [];
		}
	},
	smtpAccount: {
		async findUnique(opts) {
			const where = opts?.where || {};
			if (where.id) {
				const res = await pool.query('SELECT * FROM "SmtpAccount" WHERE id = $1 LIMIT 1', [where.id]);
				return rowOrNull(res);
			}
			if (where.userId) {
				const res = await pool.query('SELECT * FROM "SmtpAccount" WHERE "userId" = $1 LIMIT 1', [where.userId]);
				return rowOrNull(res);
			}
			return null;
		},
		async findMany(opts) {
			const where = opts?.where || {};
			const params: any[] = [];
			let sql = 'SELECT * FROM "SmtpAccount" WHERE 1=1';
			if (where.userId) {
				params.push(where.userId);
				sql += ` AND "userId" = $${params.length}`;
			}
			sql += ' ORDER BY "createdAt" ASC';
			const res = await pool.query(sql, params);
			return res.rows;
		},
		async upsert(opts) {
			const where = opts?.where || {};
			const create = opts?.create || {};
			const update = opts?.update || {};
			if (where.id || where.userId) {
				const existing = where.id
					? await dbClient.smtpAccount.findUnique({ where: { id: where.id } as any })
					: where.fromEmail
						? rowOrNull(await pool.query('SELECT * FROM "SmtpAccount" WHERE "userId" = $1 AND "fromEmail" = $2 LIMIT 1', [where.userId, where.fromEmail]))
						: await dbClient.smtpAccount.findUnique({ where: { userId: where.userId } as any });
				const now = new Date().toISOString();
				if (existing) {
					const id = existing.id;
					const { updatedAt: _updatedAt, ...updateData } = update as any;
					const fields = Object.keys(updateData);
					const values = Object.values(updateData);
					const set = fields.length > 0 ? fields.map((f, i) => `"${f}" = $${i + 1}`).join(', ') + ', ' : '';
					await pool.query(`UPDATE "SmtpAccount" SET ${set}"updatedAt" = $${fields.length + 1} WHERE id = $${fields.length + 2}`, [...values, now, id]);
					return { ...existing, ...update };
				}
				const data = ensureIdAndTimes({ ...create, createdAt: now, updatedAt: now }, true);
				const fields = Object.keys(data);
				const values = Object.values(data);
				const cols = fields.map((f) => `"${f}"`).join(',');
				const placeholders = fields.map((_, i) => `$${i + 1}`).join(',');
				const res = await pool.query(`INSERT INTO "SmtpAccount" (${cols}) VALUES (${placeholders}) RETURNING *`, values);
				return rowOrNull(res);
			}
			throw new Error('Unsupported upsert where clause');
		},
		async delete(opts) {
			const where = opts?.where || {};
			if (where.id && where.userId) {
				await pool.query('DELETE FROM "SmtpAccount" WHERE id = $1 AND "userId" = $2', [where.id, where.userId]);
				return {};
			}
			if (where.id) {
				await pool.query('DELETE FROM "SmtpAccount" WHERE id = $1', [where.id]);
				return {};
			}
			throw new Error('Unsupported delete where clause');
		}
	},
	paymentSession: {
		async create(opts) {
			const data = ensureIdAndTimes(opts.data || {}, false);
			const fields = Object.keys(data);
			const values = Object.values(data);
			const cols = fields.map((f) => `"${f}"`).join(',');
			const placeholders = fields.map((_, i) => `$${i + 1}`).join(',');
			const res = await pool.query(`INSERT INTO "PaymentSession" (${cols}) VALUES (${placeholders}) RETURNING *`, values);
			return rowOrNull(res);
		},
		async findUnique(opts) {
			const where = opts?.where || {};
			if (where.id) {
				const res = await pool.query('SELECT * FROM "PaymentSession" WHERE id = $1 LIMIT 1', [where.id]);
				return rowOrNull(res);
			}
			if (where.razorpayOrderId) {
				const res = await pool.query('SELECT * FROM "PaymentSession" WHERE "razorpayOrderId" = $1 LIMIT 1', [where.razorpayOrderId]);
				return rowOrNull(res);
			}
			return null;
		},
		async update(opts) {
			const where = opts?.where || {};
			const data = opts?.data || {};
			if (!where.id) throw new Error('Unsupported paymentSession update where clause');
			const fields = Object.keys(data);
			const values = Object.values(data);
			const set = fields.map((f, i) => `"${f}" = $${i + 1}`).join(', ');
			const sql = `UPDATE "PaymentSession" SET ${set} WHERE id = $${fields.length + 1} RETURNING *`;
			const res = await pool.query(sql, [...values, where.id]);
			return rowOrNull(res);
		},
		async updateMany(opts) {
			const where = opts?.where || {};
			const data = opts?.data || {};
			if (Object.keys(where).length === 0) return { count: 0 };
			const keys = Object.keys(where);
			const vals = Object.values(where);
			const clauses = keys.map((k, i) => `"${k}" = $${i + 1}`).join(' AND ');
			const fields = Object.keys(data);
			const values = Object.values(data);
			const set = fields.map((f, i) => `"${f}" = $${keys.length + i + 1}`).join(', ');
			const sql = `UPDATE "PaymentSession" SET ${set} WHERE ${clauses}`;
			await pool.query(sql, [...vals, ...values]);
			return { count: 0 };
		},
		async deleteMany(opts) {
			const where = opts?.where || {};
			if (Object.keys(where).length === 0) {
				await pool.query('DELETE FROM "PaymentSession"');
				return { count: 0 };
			}
			const keys = Object.keys(where);
			const vals = Object.values(where);
			const clauses = keys.map((k, i) => `"${k}" = $${i + 1}`).join(' AND ');
			await pool.query(`DELETE FROM "PaymentSession" WHERE ${clauses}`, vals);
			return { count: 0 };
		}
	},
	payment: {
		async create(opts) {
			const data = ensureIdAndTimes(opts.data || {}, true);
			const fields = Object.keys(data);
			const values = Object.values(data);
			const cols = fields.map((f) => `"${f}"`).join(',');
			const placeholders = fields.map((_, i) => `$${i + 1}`).join(',');
			const res = await pool.query(`INSERT INTO "Payment" (${cols}) VALUES (${placeholders}) RETURNING *`, values);
			return rowOrNull(res);
		},
		async findMany(opts) {
			const where = opts?.where || {};
			if (where.userId) {
				const res = await pool.query('SELECT * FROM "Payment" WHERE "userId" = $1 ORDER BY "createdAt" DESC', [where.userId]);
				return res.rows;
			}
			const res = await pool.query('SELECT * FROM "Payment"');
			return res.rows;
		},
		async deleteMany(opts) {
			const where = opts?.where || {};
			if (Object.keys(where).length === 0) {
				await pool.query('DELETE FROM "Payment"');
				return { count: 0 };
			}
			const keys = Object.keys(where);
			const vals = Object.values(where);
			const clauses = keys.map((k, i) => `"${k}" = $${i + 1}`).join(' AND ');
			await pool.query(`DELETE FROM "Payment" WHERE ${clauses}`, vals);
			return { count: 0 };
		},
		async findFirst(opts) {
			const where = opts?.where || {};
			const params: any[] = [];
			const clauses: string[] = [];
			if (where.id) {
				params.push(where.id);
				clauses.push(`id = $${params.length}`);
			}
			if (where.razorpayPaymentId) {
				params.push(where.razorpayPaymentId);
				clauses.push(`"razorpayPaymentId" = $${params.length}`);
			}
			if (where.razorpayOrderId) {
				params.push(where.razorpayOrderId);
				clauses.push(`"razorpayOrderId" = $${params.length}`);
			}
			if (where.userId) {
				params.push(where.userId);
				clauses.push(`"userId" = $${params.length}`);
			}
			if (where.status) {
				params.push(where.status);
				clauses.push(`status = $${params.length}`);
			}
			if (where.planId && typeof where.planId === "object" && "not" in where.planId && where.planId.not === null) {
				clauses.push('"planId" IS NOT NULL');
			} else if (typeof where.planId === "string") {
				params.push(where.planId);
				clauses.push(`"planId" = $${params.length}`);
			}
			if (clauses.length === 0) {
				return null;
			}

			let sql = `SELECT * FROM "Payment" WHERE ${clauses.join(' AND ')}`;
			if (opts?.orderBy?.createdAt) {
				sql += ` ORDER BY "createdAt" ${String(opts.orderBy.createdAt).toUpperCase() === "ASC" ? "ASC" : "DESC"}`;
			}
			sql += " LIMIT 1";
			const res = await pool.query(sql, params);
			return rowOrNull(res);
		},
		async upsert(opts) {
			// Simple upsert by unique constraint keys in where.create
			const where = opts?.where || {};
			const create = opts?.create || {};
			const update = opts?.update || {};
			// If where has id, try update else insert
			if (where.id || where.razorpayPaymentId) {
				const existing = await dbClient.payment.findFirst({ where: { id: where.id, razorpayPaymentId: where.razorpayPaymentId } as any });
				if (existing) {
					const fields = Object.keys(update);
					const values = Object.values(update);
					const set = fields.map((f, i) => `"${f}" = $${i + 1}`).join(', ');
					const key = where.id ? 'id' : '"razorpayPaymentId"';
					const keyValue = where.id ?? where.razorpayPaymentId;
					const sql = `UPDATE "Payment" SET ${set} WHERE ${key} = $${fields.length + 1} RETURNING *`;
					const res = await pool.query(sql, [...values, keyValue]);
					return rowOrNull(res);
				}
			}
			const toCreate = ensureIdAndTimes(create, true);
			const fields = Object.keys(toCreate);
			const values = Object.values(toCreate);
			const cols = fields.map((f) => `"${f}"`).join(',');
			const placeholders = fields.map((_, i) => `$${i + 1}`).join(',');
			const res = await pool.query(`INSERT INTO "Payment" (${cols}) VALUES (${placeholders}) RETURNING *`, values);
			return rowOrNull(res);
		},
		async updateMany(opts) {
			const where = opts?.where || {};
			const data = opts?.data || {};
			if (Object.keys(where).length === 0) return { count: 0 };
			const keys = Object.keys(where);
			const vals = Object.values(where);
			const clauses = keys.map((k, i) => `"${k}" = $${i + 1}`).join(' AND ');
			const fields = Object.keys(data);
			const values = Object.values(data);
			const set = fields.map((f, i) => `"${f}" = $${keys.length + i + 1}`).join(', ');
			const sql = `UPDATE "Payment" SET ${set} WHERE ${clauses}`;
			await pool.query(sql, [...vals, ...values]);
			return { count: 0 };
		}
	},
	systemEvent: {
		async create(opts) {
			const data = ensureIdAndTimes(opts.data || {}, false);
			if (data.metadata && typeof data.metadata !== 'string') {
				data.metadata = JSON.stringify(data.metadata);
			}
			const fields = Object.keys(data);
			const values = Object.values(data);
			const cols = fields.map((f) => `"${f}"`).join(',');
			const placeholders = fields.map((_, i) => `$${i + 1}`).join(',');
			const sql = `INSERT INTO "SystemEvent" (${cols}) VALUES (${placeholders}) RETURNING *`;
			const res = await pool.query(sql, values);
			return rowOrNull(res);
		},
		async findMany(opts) {
			const where = opts?.where || {};
			const params: any[] = [];
			let sql = 'SELECT * FROM "SystemEvent" WHERE 1=1';
			if (where.eventType) {
				params.push(where.eventType);
				sql += ` AND "eventType" = $${params.length}`;
			}
			if (where.userId) {
				params.push(where.userId);
				sql += ` AND "userId" = $${params.length}`;
			}
			if (where.createdAt && where.createdAt.gte) {
				params.push(where.createdAt.gte);
				sql += ` AND "createdAt" >= $${params.length}`;
			}
			sql += ' ORDER BY "createdAt" DESC';
			if (opts?.take) sql += ` LIMIT ${Number(opts.take)}`;
			const res = await pool.query(sql, params);
			return res.rows;
		}
	}
};

export async function connectWithRetry(opts?: { attempts?: number; delayMs?: number }) {
	const attempts = opts?.attempts ?? 1;
	const delayMs = opts?.delayMs ?? 200;

	let lastErr: unknown = null;
	for (let i = 0; i < attempts; i++) {
		try {
			await pool.query('SELECT 1');
			return { ok: true };
		} catch (err) {
			lastErr = err;
			if (i < attempts - 1) {
				await new Promise((res) => setTimeout(res, delayMs));
			}
		}
	}

	return { ok: false, error: lastErr };
}
