const express = require('express');
const session = require('express-session');
const bodyParser = require('body-parser');
const multer = require('multer');
const path = require('path');
const bcrypt = require('bcryptjs');
const cors = require('cors');
const db = require('./database');
const fs = require('fs');

const app = express();
const PORT = 3001;

const uploadDir = path.join(__dirname, 'uploads');
if (!fs.existsSync(uploadDir)) {
    fs.mkdirSync(uploadDir, { recursive: true });
}

const dataDir = path.join(__dirname, 'data');
if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
}

app.use(cors());
app.use(bodyParser.json());
app.use(bodyParser.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, 'public')));
app.use('/uploads', express.static(uploadDir));

app.use(session({
    secret: 'zhufang-secret-key-2024',
    resave: false,
    saveUninitialized: false,
    cookie: { secure: false, maxAge: 24 * 60 * 60 * 1000 }
}));

const storage = multer.diskStorage({
    destination: (req, file, cb) => {
        cb(null, uploadDir);
    },
    filename: (req, file, cb) => {
        const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
        const ext = path.extname(file.originalname);
        cb(null, 'house-' + uniqueSuffix + ext);
    }
});

const upload = multer({ storage: storage });

app.post('/api/user/register', (req, res) => {
    const { username, password, phone } = req.body;
    
    if (!username || !password) {
        return res.json({ success: false, message: '用户名和密码不能为空' });
    }

    const hashedPassword = bcrypt.hashSync(password, 10);
    
    db.run(`INSERT INTO users (username, password, phone) VALUES (?, ?, ?)`, 
        [username, hashedPassword, phone], 
        function(err) {
            if (err) {
                if (err.code === 'SQLITE_CONSTRAINT') {
                    return res.json({ success: false, message: '用户名已存在' });
                }
                return res.json({ success: false, message: '注册失败' });
            }
            res.json({ success: true, message: '注册成功' });
        }
    );
});

app.post('/api/user/login', (req, res) => {
    const { username, password } = req.body;
    
    db.get(`SELECT * FROM users WHERE username = ?`, [username], (err, row) => {
        if (err || !row) {
            return res.json({ success: false, message: '用户名或密码错误' });
        }
        
        if (bcrypt.compareSync(password, row.password)) {
            req.session.user = {
                id: row.id,
                username: row.username,
                isAdmin: false
            };
            res.json({ success: true, message: '登录成功', user: req.session.user });
        } else {
            res.json({ success: false, message: '用户名或密码错误' });
        }
    });
});

app.post('/api/admin/login', (req, res) => {
    const { username, password } = req.body;
    
    db.get(`SELECT * FROM admins WHERE username = ?`, [username], (err, row) => {
        if (err || !row) {
            return res.json({ success: false, message: '用户名或密码错误' });
        }
        
        if (bcrypt.compareSync(password, row.password)) {
            req.session.user = {
                id: row.id,
                username: row.username,
                isAdmin: true
            };
            res.json({ success: true, message: '登录成功', user: req.session.user });
        } else {
            res.json({ success: false, message: '用户名或密码错误' });
        }
    });
});

app.post('/api/logout', (req, res) => {
    req.session.destroy();
    res.json({ success: true, message: '已登出' });
});

app.get('/api/session', (req, res) => {
    if (req.session.user) {
        res.json({ loggedIn: true, user: req.session.user });
    } else {
        res.json({ loggedIn: false });
    }
});

const requireAuth = (req, res, next) => {
    if (req.session.user) {
        next();
    } else {
        res.status(401).json({ success: false, message: '请先登录' });
    }
};

const requireAdmin = (req, res, next) => {
    if (req.session.user && req.session.user.isAdmin) {
        next();
    } else {
        res.status(401).json({ success: false, message: '需要管理员权限' });
    }
};

app.post('/api/houses', requireAuth, upload.array('images', 5), (req, res) => {
    const { title, location, area, price, description, owner_phone } = req.body;
    const user_id = req.session.user.id;
    
    const images = req.files ? req.files.map(file => '/uploads/' + file.filename).join(',') : '';
    
    db.run(`INSERT INTO houses (user_id, title, location, area, price, description, owner_phone, images) 
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [user_id, title, location, area, price, description, owner_phone, images],
        function(err) {
            if (err) {
                console.error(err);
                return res.json({ success: false, message: '发布失败' });
            }
            res.json({ success: true, message: '房源已提交，等待管理员审核' });
        }
    );
});

app.get('/api/houses', (req, res) => {
    const { area, status } = req.query;
    let sql = `SELECT * FROM houses WHERE status = 'approved'`;
    let params = [];
    
    if (area) {
        sql += ` AND area = ?`;
        params.push(area);
    }
    
    db.all(sql, params, (err, rows) => {
        if (err) {
            return res.json({ success: false, message: '查询失败' });
        }
        res.json({ success: true, houses: rows });
    });
});

app.get('/api/houses/:id', (req, res) => {
    const { id } = req.params;
    
    db.get(`SELECT * FROM houses WHERE id = ?`, [id], (err, row) => {
        if (err || !row) {
            return res.json({ success: false, message: '房源不存在' });
        }
        res.json({ success: true, house: row });
    });
});

app.get('/api/admin/houses', requireAdmin, (req, res) => {
    const { status } = req.query;
    let sql = `SELECT h.*, u.username as owner_name FROM houses h 
               LEFT JOIN users u ON h.user_id = u.id`;
    let params = [];
    
    if (status) {
        sql += ` WHERE h.status = ?`;
        params.push(status);
    }
    sql += ` ORDER BY h.created_at DESC`;
    
    db.all(sql, params, (err, rows) => {
        if (err) {
            return res.json({ success: false, message: '查询失败' });
        }
        res.json({ success: true, houses: rows });
    });
});

app.put('/api/admin/houses/:id/approve', requireAdmin, (req, res) => {
    const { id } = req.params;
    
    db.run(`UPDATE houses SET status = 'approved' WHERE id = ?`, [id], function(err) {
        if (err) {
            return res.json({ success: false, message: '审核失败' });
        }
        res.json({ success: true, message: '审核通过' });
    });
});

app.put('/api/admin/houses/:id/reject', requireAdmin, (req, res) => {
    const { id } = req.params;
    
    db.run(`UPDATE houses SET status = 'rejected' WHERE id = ?`, [id], function(err) {
        if (err) {
            return res.json({ success: false, message: '操作失败' });
        }
        res.json({ success: true, message: '已拒绝该房源' });
    });
});

app.put('/api/admin/houses/:id/rented', requireAdmin, (req, res) => {
    const { id } = req.params;
    const { is_rented } = req.body;
    
    db.run(`UPDATE houses SET is_rented = ? WHERE id = ?`, [is_rented ? 1 : 0, id], function(err) {
        if (err) {
            return res.json({ success: false, message: '操作失败' });
        }
        res.json({ success: true, message: is_rented ? '已标记为已出租' : '已标记为未出租' });
    });
});

app.get('/api/admin/stats', requireAdmin, (req, res) => {
    db.all(`SELECT 
        (SELECT COUNT(*) FROM houses WHERE status = 'pending') as pending_count,
        (SELECT COUNT(*) FROM houses WHERE status = 'approved') as approved_count,
        (SELECT COUNT(*) FROM houses WHERE status = 'rejected') as rejected_count,
        (SELECT COUNT(*) FROM houses WHERE is_rented = 1) as rented_count,
        (SELECT COUNT(*) FROM users) as user_count
    `, (err, rows) => {
        if (err) {
            return res.json({ success: false, message: '统计失败' });
        }
        res.json({ success: true, stats: rows[0] });
    });
});

app.get('/api/my-houses', requireAuth, (req, res) => {
    const user_id = req.session.user.id;
    
    db.all(`SELECT * FROM houses WHERE user_id = ? ORDER BY created_at DESC`, [user_id], (err, rows) => {
        if (err) {
            return res.json({ success: false, message: '查询失败' });
        }
        res.json({ success: true, houses: rows });
    });
});

app.get('/api/areas', (req, res) => {
    const areas = [
        '东城区', '西城区', '朝阳区', '丰台区', '石景山区', '海淀区',
        '门头沟区', '房山区', '通州区', '顺义区', '昌平区', '大兴区',
        '怀柔区', '平谷区', '密云区', '延庆区'
    ];
    res.json({ success: true, areas });
});

app.listen(PORT, () => {
    console.log(`服务器运行在 http://localhost:${PORT}`);
});
