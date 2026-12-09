import mongoose from 'mongoose';
import Invoice from '../models/Invoice.js';

const calculateTotal = (lineItems) => {
    return lineItems.reduce((sum, item) => sum + item.quantity * item.rate, 0);
};

// numbering continues from this user's latest invoice
const generateInvoiceNumber = async (userId) => {
    const last = await Invoice.findOne({ createdBy: userId })
        .sort({ createdAt: -1 })
        .select('invoiceNumber');

    const lastNumber = last ? parseInt(last.invoiceNumber.replace('INV-', ''), 10) : 0;
    return `INV-${String(lastNumber + 1).padStart(4, '0')}`;
};

const notFound = (res) => res.status(404).json({ message: 'Invoice not found' });

export const createInvoice = async (req, res) => {
    try {
        const { project, client, lineItems, dueDate, status } = req.body;

        if (!project || !client || !lineItems || !dueDate) {
            return res.status(400).json({
                message: 'Project, client, lineItems, and dueDate are required',
            });
        }

        const total = calculateTotal(lineItems);

        // retry in case two invoices are created at the same moment
        let invoice;
        for (let attempt = 0; attempt < 3; attempt++) {
            try {
                invoice = await Invoice.create({
                    invoiceNumber: await generateInvoiceNumber(req.user.id),
                    project,
                    client,
                    lineItems,
                    total,
                    dueDate,
                    status,
                    createdBy: req.user.id,
                });
                break;
            } catch (err) {
                if (err.code !== 11000 || attempt === 2) throw err;
            }
        }

        res.status(201).json(invoice);
    } catch (err) {
        res.status(500).json({ message: 'Server error', error: err.message });
    }
};

export const getInvoices = async (req, res) => {
    try {
        const filter = { createdBy: req.user.id };

        // only accept plain strings so query operators can't be injected
        if (typeof req.query.status === 'string') filter.status = req.query.status;
        if (typeof req.query.project === 'string' && mongoose.isValidObjectId(req.query.project)) {
            filter.project = req.query.project;
        }

        const invoices = await Invoice.find(filter)
            .populate('client', 'name company')
            .populate('project', 'title')
            .sort({ createdAt: -1 });

        res.status(200).json(invoices);
    } catch (err) {
        res.status(500).json({ message: 'Server error', error: err.message });
    }
};

export const getInvoiceById = async (req, res) => {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) return notFound(res);

        const invoice = await Invoice.findOne({
            _id: req.params.id,
            createdBy: req.user.id,
        })
            .populate('client', 'name company')
            .populate('project', 'title');

        if (!invoice) return notFound(res);

        res.status(200).json(invoice);
    } catch (err) {
        res.status(500).json({ message: 'Server error', error: err.message });
    }
};

export const updateInvoice = async (req, res) => {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) return notFound(res);

        const { project, client, lineItems, dueDate, status } = req.body;

        // whitelist fields, so createdBy and invoiceNumber can't be changed
        const updates = {};
        if (project) updates.project = project;
        if (client) updates.client = client;
        if (dueDate) updates.dueDate = dueDate;
        if (status) updates.status = status;
        if (lineItems) {
            updates.lineItems = lineItems;
            updates.total = calculateTotal(lineItems);
        }

        const invoice = await Invoice.findOneAndUpdate(
            { _id: req.params.id, createdBy: req.user.id },
            updates,
            { new: true, runValidators: true }
        )
            .populate('client', 'name company')
            .populate('project', 'title');

        if (!invoice) return notFound(res);

        res.status(200).json(invoice);
    } catch (err) {
        res.status(500).json({ message: 'Server error', error: err.message });
    }
};

export const markInvoicePaid = async (req, res) => {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) return notFound(res);

        const invoice = await Invoice.findOneAndUpdate(
            { _id: req.params.id, createdBy: req.user.id },
            { status: 'paid', paidAt: new Date() },
            { new: true, runValidators: true }
        );

        if (!invoice) return notFound(res);

        res.status(200).json(invoice);
    } catch (err) {
        res.status(500).json({ message: 'Server error', error: err.message });
    }
};

export const deleteInvoice = async (req, res) => {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) return notFound(res);

        const invoice = await Invoice.findOneAndDelete({
            _id: req.params.id,
            createdBy: req.user.id,
        });

        if (!invoice) return notFound(res);

        res.status(200).json({ message: 'Invoice deleted' });
    } catch (err) {
        res.status(500).json({ message: 'Server error', error: err.message });
    }
};