// 渲染命令执行器
// 负责处理所有渲染类命令（CMD_CATEGORY_RENDER）

import {
    RENDER_CMD_CLEAR,
    RENDER_CMD_DRAW_INSTANCED
} from './command-constants.js';
import { RenderContext } from './render-context.js';
import { WebGPURenderer } from './webgpu-renderer.js'

export class RenderCommandExecutor {
    constructor(renderContext) {
        /**
         * @type RenderContext
         */
        this._renderContext = renderContext;
        this.currentEncoder = null;
        /**
         * @type GPURenderPass
         */
        this.currentPass = null;
    }

    // 开始渲染帧（创建编码器和渲染通道）
    beginFrame() {
        const device = this._renderContext.getDevice();
        const context = this._renderContext.getContext();

        this.currentEncoder = device.createCommandEncoder();
        this.beginRenderPass(context);
    }

    // 结束渲染帧（提交命令）
    endFrame() {
        if (this.currentPass) {
            this.currentPass.end();
        }

        if (this.currentEncoder) {
            const device = this._renderContext.getDevice();
            const commandBuffer = this.currentEncoder.finish();
            device.queue.submit([commandBuffer]);
        }

        this.cleanup();
    }

    // 开始渲染通道
    beginRenderPass(context) {
        const canvasTexture = context.getCurrentTexture();
        const renderPassDescriptor = {
            colorAttachments: [{
                view: canvasTexture.createView(),
                loadOp: 'clear',
                storeOp: 'store',
                clearValue: { r: 0.1, g: 0.1, b: 0.1, a: 1.0 }
            }]
        };

        this.currentPass = this.currentEncoder.beginRenderPass(renderPassDescriptor);

        this.currentPass.setPipeline(this._renderContext.getRenderer().sdfPipeline);
        this.currentPass.setBindGroup(1, this._renderContext.getRenderer().getUniformBindGroup())
    }

    // 执行单个渲染命令
    executeCommand(cmdId, data, offset) {
        switch (cmdId) {
            case RENDER_CMD_CLEAR:
                this.executeClearCommand(data, offset);
                break;
            case RENDER_CMD_DRAW_INSTANCED:
                this.executeDrawStroke(data, offset);
                break;
            default:
                console.warn(`未知的渲染命令编号: ${cmdId}`);
        }
    }

    executeDrawStroke(data, offset) {
        // 解析: vertex_id(4) + color_id(4) + transform(64) + flags(4) = 76 字节
        const header = new Uint32Array(data.buffer, data.byteOffset + offset, 2);
        const [stroke_id] = header;

        // 读取变换矩阵 (16 floats = 64 bytes)
        const transform = new Float32Array(data.buffer, data.byteOffset + offset + 8, 16);

        console.log(`绘制笔画 id=${stroke_id}`);

        const res = this._renderContext.getSrcMgr().getResource(stroke_id);
        if (!res) {
            console.warn(`绘制失败: resource: ${res} 未找到`);
            return;
        }
        console.log(`bind group=${res.bindGroup}`);

        this.currentPass.setBindGroup(0, res.bindGroup);
        // vertex在shader内是硬编码的，对应3个顶点
        this.currentPass.draw(3);
    }

    // 执行清除命令
    executeClearCommand(data, offset) {
        const clearColor = new Float32Array(data.buffer, data.byteOffset + offset, 4);
        const clearDepth = new Float32Array(data.buffer, data.byteOffset + offset + 16, 1)[0];
        const clearFlags = new Uint32Array(data.buffer, data.byteOffset + offset + 20, 1)[0];

        console.log(`清除命令: 颜色=[${clearColor.join(', ')}], 深度=${clearDepth}, 标志=${clearFlags}`);
    }

    // 清理资源
    cleanup() {
        this.currentEncoder = null;
        this.currentPass = null;
    }
}
