const express = require('express');
const cors = require('cors');
const bodyParser = require('body-parser');
const sqlite3 = require('sqlite3').verbose();
const fileUpload = require('express-fileupload');
const path = require('path');
const fs = require('fs');

const app = express();
const PORT = process.env.PORT || 3000;

// Persistent storage paths (Render Disk: e.g. /var/data)
const DATA_DIR = process.env.DATA_DIR || (fs.existsSync('/var/data') ? '/var/data' : __dirname);
const UPLOAD_DIR = process.env.UPLOAD_DIR || path.join(DATA_DIR, 'uploads');
const DB_PATH = process.env.DB_PATH || path.join(DATA_DIR, 'menu.db');

if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
}
if (!fs.existsSync(UPLOAD_DIR)) {
    fs.mkdirSync(UPLOAD_DIR, { recursive: true });
}

app.use(cors());
app.use(bodyParser.json());
app.use(bodyParser.urlencoded({ extended: true }));
app.use(fileUpload({ createParentPath: true }));
app.use(express.static(path.join(__dirname, 'public')));

// Serve uploaded images from persistent disk, with fallback to legacy public/uploads
app.use('/uploads', express.static(UPLOAD_DIR));
app.use('/uploads', express.static(path.join(__dirname, 'public/uploads')));

const db = new sqlite3.Database(DB_PATH, (err) => {
    if (err) console.error('Database error:', err.message);
    else console.log('Connected to SQLite Database at:', DB_PATH);
});

function moveFileAsync(fileObj, destPath) {
    return new Promise((resolve, reject) => {
        fileObj.mv(destPath, (err) => {
            if (err) reject(err);
            else resolve();
        });
    });
}

db.serialize(() => {
    db.run(`CREATE TABLE IF NOT EXISTS menu (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        title TEXT NOT NULL,
        category TEXT NOT NULL,
        price REAL NOT NULL,
        description TEXT,
        image_url TEXT,
        is_featured INTEGER DEFAULT 0,
        is_available INTEGER DEFAULT 1
    )`);

    db.run(`CREATE TABLE IF NOT EXISTS settings (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        restaurant_name TEXT,
        subtitle TEXT,
        working_hours TEXT,
        address TEXT,
        logo_url TEXT,
        social_facebook TEXT,
        social_tiktok TEXT,
        social_instagram TEXT,
        social_whatsapp TEXT,
        social_email TEXT,
        developer_link TEXT,
        theme_color TEXT
    )`);

    db.run(`CREATE TABLE IF NOT EXISTS payments (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        bank_name TEXT NOT NULL,
        account_number TEXT NOT NULL,
        account_holder TEXT
    )`);

    db.run(`CREATE TABLE IF NOT EXISTS feedback (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT,
        contact TEXT,
        rating TEXT,
        message TEXT,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )`);

    // Safe migrations for existing databases
    db.run(`ALTER TABLE menu ADD COLUMN is_available INTEGER DEFAULT 1`, () => {});
    db.run(`ALTER TABLE settings ADD COLUMN logo_url TEXT`, () => {});

    db.get(`SELECT COUNT(*) as count FROM settings`, (err, row) => {
        if (row && row.count === 0) {
            db.run(
                `INSERT INTO settings (restaurant_name, subtitle, working_hours, address, theme_color) VALUES (?, ?, ?, ?, ?)`,
                [
                    'ሂጅራ ሬስቶራንት - Hijra Restaurant',
                    'Delicious food that makes your life wonderful! ጣፋጭ ምግቦች ህይወትን ያድሳሉ',
                    '08:00 AM - 10:00 PM',
                    'አዲስ አበባ፣ ኢትዮጵያ',
                    '#d4af37'
                ]
            );
        }
    });
});

// --- API ENDPOINTS ---
app.get('/api/menu', (req, res) => {
    db.all('SELECT * FROM menu ORDER BY id DESC', [], (err, rows) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json(rows);
    });
});

app.post('/api/menu', async (req, res) => {
    try {
        const { title, category, price, description, is_featured } = req.body;
        let image_url = '';

        if (req.files && req.files.image) {
            const imageFile = req.files.image;
            const fileName = Date.now() + '-' + imageFile.name.replace(/\s+/g, '_');
            const uploadPath = path.join(UPLOAD_DIR, fileName);
            await moveFileAsync(imageFile, uploadPath);
            image_url = '/uploads/' + fileName;
        }

        const sql = `INSERT INTO menu (title, category, price, description, image_url, is_featured, is_available) VALUES (?, ?, ?, ?, ?, ?, 1)`;
        db.run(sql, [title, category, price, description, image_url, Number(is_featured) ? 1 : 0], function (err) {
            if (err) return res.status(500).json({ error: err.message });
            res.json({ message: 'ምግብ በስኬት ተጨምሯል!', id: this.lastID, image_url });
        });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/menu/status/:id', (req, res) => {
    const isAvailable = Number(req.body.is_available) === 0 ? 0 : 1;
    db.run(`UPDATE menu SET is_available = ? WHERE id = ?`, [isAvailable, req.params.id], function (err) {
        if (err) return res.status(500).json({ error: err.message });
        res.json({ message: 'የምግብ ሁኔታ ተቀይሯል!', is_available: isAvailable });
    });
});

app.post('/api/menu/special/:id', (req, res) => {
    const isFeatured = Number(req.body.is_featured) === 1 ? 1 : 0;
    db.run(`UPDATE menu SET is_featured = ? WHERE id = ?`, [isFeatured, req.params.id], function (err) {
        if (err) return res.status(500).json({ error: err.message });
        res.json({ message: 'ልዩ ምግብ ሁኔታ ተቀይሯል!', is_featured: isFeatured });
    });
});

app.delete('/api/menu/:id', (req, res) => {
    db.run(`DELETE FROM menu WHERE id = ?`, req.params.id, function (err) {
        if (err) return res.status(500).json({ error: err.message });
        res.json({ message: 'ምግቡ ተሰርዟል!' });
    });
});

app.get('/api/settings', (req, res) => {
    db.get('SELECT * FROM settings WHERE id = 1', [], (err, row) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json(row || {});
    });
});

app.post('/api/settings', async (req, res) => {
    try {
        const {
            restaurant_name,
            subtitle,
            working_hours,
            address,
            social_facebook,
            social_tiktok,
            social_instagram,
            social_whatsapp,
            social_email,
            developer_link,
            theme_color,
            old_logo_url
        } = req.body;

        let logo_url = old_logo_url || '';
        if (req.files && req.files.logo) {
            const logoFile = req.files.logo;
            const fileName = 'logo-' + Date.now() + '-' + logoFile.name.replace(/\s+/g, '_');
            const uploadPath = path.join(UPLOAD_DIR, fileName);
            await moveFileAsync(logoFile, uploadPath);
            logo_url = '/uploads/' + fileName;
        }

        const sql = `UPDATE settings SET
            restaurant_name = ?, subtitle = ?, working_hours = ?, address = ?, logo_url = ?,
            social_facebook = ?, social_tiktok = ?, social_instagram = ?, social_whatsapp = ?,
            social_email = ?, developer_link = ?, theme_color = ?
            WHERE id = 1`;

        db.run(
            sql,
            [
                restaurant_name,
                subtitle,
                working_hours,
                address,
                logo_url,
                social_facebook,
                social_tiktok,
                social_instagram,
                social_whatsapp,
                social_email,
                developer_link,
                theme_color || '#d4af37'
            ],
            function (err) {
                if (err) return res.status(500).json({ error: err.message });
                res.json({ message: 'ቅንብሮች ተስተካክለዋል!', logo_url });
            }
        );
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.get('/api/payments', (req, res) => {
    db.all('SELECT * FROM payments ORDER BY id DESC', [], (err, rows) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json(rows);
    });
});

app.post('/api/payments', (req, res) => {
    const { bank_name, account_number, account_holder } = req.body;
    db.run(
        `INSERT INTO payments (bank_name, account_number, account_holder) VALUES (?, ?, ?)`,
        [bank_name, account_number, account_holder],
        function (err) {
            if (err) return res.status(500).json({ error: err.message });
            res.json({ message: 'የክፍያ አካውንት ተጨምሯል!', id: this.lastID });
        }
    );
});

app.delete('/api/payments/:id', (req, res) => {
    db.run(`DELETE FROM payments WHERE id = ?`, req.params.id, function (err) {
        if (err) return res.status(500).json({ error: err.message });
        res.json({ message: 'ተሰርዟል!' });
    });
});

app.post('/api/feedback', (req, res) => {
    const { name, contact, rating, message } = req.body;
    db.run(
        `INSERT INTO feedback (name, contact, rating, message) VALUES (?, ?, ?, ?)`,
        [name, contact, rating, message],
        function (err) {
            if (err) return res.status(500).json({ error: err.message });
            res.json({ message: 'አስተያየት ተቀምጧል!', id: this.lastID });
        }
    );
});

app.listen(PORT, () => {
    console.log(`Server is running on port ${PORT}`);
});
