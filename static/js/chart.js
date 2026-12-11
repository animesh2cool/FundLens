/**
 * Minimal canvas-based line chart
 * No external dependencies
 */

class LineChart {
    constructor(canvasId, tooltipId) {
        this.canvas = document.getElementById(canvasId);
        this.ctx = this.canvas.getContext("2d");
        this.tooltip = document.getElementById(tooltipId);
        this.data = [];
        this.padding = { top: 20, right: 20, bottom: 44, left: 68 };
        this.hoveredIndex = null;

        this._bindEvents();
    }

    _bindEvents() {
        this.canvas.addEventListener("mousemove", (e) => this._onMouseMove(e));
        this.canvas.addEventListener("mouseleave", () => {
            this.hoveredIndex = null;
            this.tooltip.classList.add("hidden");
            this._draw();
        });
        window.addEventListener("resize", () => this.render(this.data));
    }

    _onMouseMove(e) {
        if (!this.data.length) return;
        const rect = this.canvas.getBoundingClientRect();
        const mx = e.clientX - rect.left;

        const { left, right } = this.padding;
        const w = this.canvas.width - left - right;
        const count = this.data.length;

        const idx = Math.round(((mx - left) / w) * (count - 1));
        const clamped = Math.max(0, Math.min(count - 1, idx));

        if (clamped !== this.hoveredIndex) {
            this.hoveredIndex = clamped;
            this._draw();
            this._showTooltip(e, this.data[clamped]);
        }
    }

    _showTooltip(e, point) {
        const rect = this.canvas.getBoundingClientRect();
        const x = this.canvas.width * (this.hoveredIndex / (this.data.length - 1));
        const canvasTop = this._yCoord(point.nav);

        this.tooltip.classList.remove("hidden");
        this.tooltip.innerHTML = `
            <div class="tooltip-date">${point.date}</div>
            <div class="tooltip-nav">₹ ${(+point.nav).toFixed(4)}</div>
        `;

        // Position relative to chart wrapper
        const wrapper = this.canvas.parentElement;
        const wrapperRect = wrapper.getBoundingClientRect();
        const left = e.clientX - wrapperRect.left;
        const top  = canvasTop;

        this.tooltip.style.left = `${left}px`;
        this.tooltip.style.top  = `${top}px`;
    }

    _yCoord(nav) {
        const { top, bottom } = this.padding;
        const h = this.canvas.height - top - bottom;
        return top + h - ((nav - this.minNav) / (this.maxNav - this.minNav)) * h;
    }

    _xCoord(index) {
        const { left, right } = this.padding;
        const w = this.canvas.width - left - right;
        return left + (index / (this.data.length - 1)) * w;
    }

    render(data) {
        if (!data || data.length === 0) return;
        this.data = data;

        // Resize canvas to its display size
        const dpr = window.devicePixelRatio || 1;
        const rect = this.canvas.parentElement.getBoundingClientRect();
        this.canvas.width  = rect.width * dpr;
        this.canvas.height = rect.height * dpr;
        this.ctx.scale(dpr, dpr);
        this.canvas.style.width  = rect.width + "px";
        this.canvas.style.height = rect.height + "px";

        // Set display dimensions for coord calculations
        this._displayW = rect.width;
        this._displayH = rect.height;

        const navs = data.map(d => +d.nav);
        const padding = (Math.max(...navs) - Math.min(...navs)) * 0.08 || 1;
        this.minNav = Math.min(...navs) - padding;
        this.maxNav = Math.max(...navs) + padding;

        this._draw();
    }

    _draw() {
        const ctx = this.ctx;
        const dpr = window.devicePixelRatio || 1;
        const W = this._displayW || this.canvas.width / dpr;
        const H = this._displayH || this.canvas.height / dpr;
        const { top, right, bottom, left } = this.padding;
        const w = W - left - right;
        const h = H - top - bottom;

        ctx.clearRect(0, 0, W * dpr, H * dpr);
        ctx.save();

        const yCoord = (nav) => top + h - ((nav - this.minNav) / (this.maxNav - this.minNav)) * h;
        const xCoord = (i)   => left + (i / (this.data.length - 1)) * w;

        // Grid lines
        const yTicks = 5;
        ctx.strokeStyle = "rgba(42,45,62,0.8)";
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 4]);
        for (let i = 0; i <= yTicks; i++) {
            const nav = this.minNav + ((this.maxNav - this.minNav) / yTicks) * i;
            const y = yCoord(nav);
            ctx.beginPath();
            ctx.moveTo(left, y);
            ctx.lineTo(W - right, y);
            ctx.stroke();

            // Y label
            ctx.fillStyle = "#8b8fa8";
            ctx.font = "11px system-ui";
            ctx.textAlign = "right";
            ctx.fillText("₹" + nav.toFixed(0), left - 8, y + 4);
        }
        ctx.setLineDash([]);

        // X axis labels (pick ~6 evenly spaced)
        ctx.fillStyle = "#8b8fa8";
        ctx.font = "11px system-ui";
        ctx.textAlign = "center";
        const labelCount = Math.min(6, this.data.length);
        for (let i = 0; i < labelCount; i++) {
            const dataIdx = Math.round((i / (labelCount - 1)) * (this.data.length - 1));
            const x = xCoord(dataIdx);
            ctx.fillText(this.data[dataIdx].date, x, H - bottom + 18);
        }

        // Gradient fill
        const grad = ctx.createLinearGradient(0, top, 0, top + h);
        grad.addColorStop(0, "rgba(79,142,247,0.25)");
        grad.addColorStop(1, "rgba(79,142,247,0)");

        ctx.beginPath();
        this.data.forEach((d, i) => {
            const x = xCoord(i), y = yCoord(+d.nav);
            i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
        });
        ctx.lineTo(xCoord(this.data.length - 1), top + h);
        ctx.lineTo(xCoord(0), top + h);
        ctx.closePath();
        ctx.fillStyle = grad;
        ctx.fill();

        // Line
        ctx.beginPath();
        ctx.strokeStyle = "#4f8ef7";
        ctx.lineWidth = 2;
        ctx.lineJoin = "round";
        this.data.forEach((d, i) => {
            const x = xCoord(i), y = yCoord(+d.nav);
            i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
        });
        ctx.stroke();

        // Hover dot
        if (this.hoveredIndex !== null) {
            const d = this.data[this.hoveredIndex];
            const x = xCoord(this.hoveredIndex), y = yCoord(+d.nav);
            ctx.beginPath();
            ctx.arc(x, y, 5, 0, Math.PI * 2);
            ctx.fillStyle = "#4f8ef7";
            ctx.fill();
            ctx.beginPath();
            ctx.arc(x, y, 8, 0, Math.PI * 2);
            ctx.strokeStyle = "rgba(79,142,247,0.4)";
            ctx.lineWidth = 2;
            ctx.stroke();

            // Vertical crosshair line
            ctx.beginPath();
            ctx.setLineDash([4, 4]);
            ctx.strokeStyle = "rgba(79,142,247,0.3)";
            ctx.lineWidth = 1;
            ctx.moveTo(x, top);
            ctx.lineTo(x, top + h);
            ctx.stroke();
            ctx.setLineDash([]);
        }

        ctx.restore();
    }
}

// Export to global scope
window.LineChart = LineChart;
