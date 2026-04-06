// 渲染命令执行器
// 负责处理所有渲染类命令（CMD_CATEGORY_RENDER）

import {
    RENDER_CMD_CLEAR,
    RENDER_CMD_SET_PIPELINE,
    RENDER_CMD_REGISTER_RESOURCE,
    RENDER_CMD_UPDATE_RESOURCE,
    RENDER_CMD_DRAW_OBJECT,
    RENDER_CMD_DRAW_INSTANCED
} from './command-constants.js';
import { RenderContext } from './render-context.js';

export class RenderCommandExecutor {
    constructor(renderContext) {
        /**
         * @type RenderContext
         */
        this.renderContext = renderContext;
        this.currentEncoder = null;
        this.currentPass = null;
    }

    // 开始渲染帧（创建编码器和渲染通道）
    beginFrame() {
        const device = this.renderContext.getDevice();
        const context = this.renderContext.getContext();

        this.currentEncoder = device.createCommandEncoder();
        this.beginRenderPass(context);
    }

    // 结束渲染帧（提交命令）
    endFrame() {
        if (this.currentPass) {
            this.currentPass.end();
        }

        if (this.currentEncoder) {
            const device = this.renderContext.getDevice();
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

        // 使用默认管线
        const defaultPipeline = this.renderContext.getDefaultPipeline();
        if (defaultPipeline) {
            this.currentPass.setPipeline(defaultPipeline);
        }
    }

    // 执行单个渲染命令
    executeCommand(cmdId, data, offset) {
        switch (cmdId) {
            case RENDER_CMD_CLEAR:
                this.executeClearCommand(data, offset);
                break;
            case RENDER_CMD_SET_PIPELINE:
                this.executeSetPipelineCommand(data, offset);
                break;
            case RENDER_CMD_REGISTER_RESOURCE:
                this.executeRegisterResource(data, offset);
                break;
            case RENDER_CMD_UPDATE_RESOURCE:
                this.executeUpdateResource(data, offset);
                break;
            case RENDER_CMD_DRAW_OBJECT:
                this.executeDrawObject(data, offset);
                break;
            case RENDER_CMD_DRAW_INSTANCED:
                // TODO 改名DRAW STROKE
                this.executeDrawStroke(data, offset);
                break;
            default:
                console.warn(`未知的渲染命令编号: ${cmdId}`);
        }
    }

    // 处理资源注册
    executeRegisterResource(data, offset) {
        const header = new Uint32Array(data.buffer, data.byteOffset + offset, 4);
        const [resourceType, resourceId, dataPtr, dataSize] = header;

        console.log(`注册资源: id=${resourceId}, type=${resourceType}, ptr=${dataPtr}, size=${dataSize}`);

        this.renderContext.registerResource(resourceId, resourceType, dataPtr, dataSize);
    }

    // 处理资源更新
    executeUpdateResource(data, offset) {
        const header = new Uint32Array(data.buffer, data.byteOffset + offset, 5);
        const [resourceId, dataPtr, dataSize, version] = header;

        console.log(`更新资源: id=${resourceId}, ptr=${dataPtr}, size=${dataSize}, version=${version}`);

        this.renderContext.updateResource(resourceId, dataPtr, dataSize, version);
    }

    // 绘制对象（新的高层命令）
    executeDrawObject(data, offset) {
        // 解析: vertex_id(4) + color_id(4) + transform(64) + flags(4) = 76 字节
        const header = new Uint32Array(data.buffer, data.byteOffset + offset, 2);
        const [vertexResourceId, colorResourceId] = header;

        // 读取变换矩阵 (16 floats = 64 bytes)
        const transform = new Float32Array(data.buffer, data.byteOffset + offset + 8, 16);

        console.log(`绘制对象: vertex=${vertexResourceId}, color=${colorResourceId}`);

        // 获取顶点缓冲区
        const vertexBuffer = this.renderContext.getResourceBuffer(vertexResourceId);
        if (!vertexBuffer) {
            console.warn(`绘制失败: 顶点资源 ${vertexResourceId} 未找到`);
            return;
        }

        // 绑定顶点缓冲区（slot 0）
        this.currentPass.setVertexBuffer(0, vertexBuffer);

        // 绑定颜色缓冲区（slot 1，如果有）
        if (colorResourceId !== 0) {
            const colorBuffer = this.renderContext.getResourceBuffer(colorResourceId);
            if (colorBuffer) {
                this.currentPass.setVertexBuffer(1, colorBuffer);
            }
        }

        // 设置变换矩阵（这里简化处理，实际应该通过 uniform 或 push constant）
        // TODO: 实现 uniform 绑定来传递 transform 矩阵

        // 绘制（顶点数根据资源大小计算）
        const vertexCount = vertexBuffer.size / (3 * 4); // 3 floats * 4 bytes
        this.currentPass.draw(vertexCount);
    }

    // TODO 绘制笔画
    executeDrawStroke(data, offset) {
        // 解析: vertex_id(4) + color_id(4) + transform(64) + flags(4) = 76 字节
        const header = new Uint32Array(data.buffer, data.byteOffset + offset, 2);
        const [stroke_id] = header;

        // 读取变换矩阵 (16 floats = 64 bytes)
        const transform = new Float32Array(data.buffer, data.byteOffset + offset + 8, 16);

        console.log(`绘制对象: vertex=${vertexResourceId}, color=${colorResourceId}`);

        // 获取顶点缓冲区
        const vertexBuffer = this.renderContext.getResourceBuffer(vertexResourceId);
        if (!vertexBuffer) {
            console.warn(`绘制失败: 顶点资源 ${vertexResourceId} 未找到`);
            return;
        }

        // 绑定顶点缓冲区（slot 0）
        this.currentPass.setVertexBuffer(0, vertexBuffer);

        // 绘制（顶点数根据资源大小计算）
        const vertexCount = vertexBuffer.size / (3 * 4); // 3 floats * 4 bytes

        // TODO hard code bind other pipeline
        this.currentPass.draw(vertexCount);
    }

    // 执行清除命令
    executeClearCommand(data, offset) {
        const clearColor = new Float32Array(data.buffer, data.byteOffset + offset, 4);
        const clearDepth = new Float32Array(data.buffer, data.byteOffset + offset + 16, 1)[0];
        const clearFlags = new Uint32Array(data.buffer, data.byteOffset + offset + 20, 1)[0];

        console.log(`清除命令: 颜色=[${clearColor.join(', ')}], 深度=${clearDepth}, 标志=${clearFlags}`);
    }

    // 执行设置管线命令
    executeSetPipelineCommand(data, offset) {
        const header = new Uint32Array(data.buffer, data.byteOffset + offset, 2);
        const [pipelineId, bindGroupId] = header;

        console.log(`设置管线命令: PipelineID=${pipelineId}, BindGroupID=${bindGroupId}`);

        const pipeline = this.renderContext.getPipeline(pipelineId) || this.renderContext.getDefaultPipeline();
        if (pipeline && this.currentPass) {
            this.currentPass.setPipeline(pipeline);
        }
    }

    // 清理资源
    cleanup() {
        this.currentEncoder = null;
        this.currentPass = null;
    }
}
