// 渲染命令执行器
// 负责处理所有渲染类命令（CMD_CATEGORY_RENDER）

import {
    RENDER_CMD_SET_PIPELINE,
    RENDER_CMD_SET_VERTEX_BUFFER,
    RENDER_CMD_SET_INDEX_BUFFER,
    RENDER_CMD_DRAW,
    RENDER_CMD_DRAW_INDEXED,
    RENDER_CMD_SET_UNIFORM,
    RENDER_CMD_CLEAR,
    RENDER_CMD_PRESENT
} from './command-constants.js';

export class RenderCommandExecutor {
    constructor(device, context) {
        this.device = device;
        this.context = context;
        this.renderPipeline = null;
        this.vertexBuffers = new Map();
        this.colorBuffers = new Map();
        this.currentPipeline = null;
        this.currentEncoder = null;
        this.currentPass = null;
    }

    // 设置渲染管线
    setRenderPipeline(pipeline) {
        this.renderPipeline = pipeline;
    }

    // 添加顶点缓冲区
    addVertexBuffer(id, buffer) {
        this.vertexBuffers.set(id, buffer);
    }

    // 添加颜色缓冲区
    addColorBuffer(id, buffer) {
        this.colorBuffers.set(id, buffer);
    }

    // 开始渲染帧（创建编码器和渲染通道）
    beginFrame() {
        this.currentEncoder = this.device.createCommandEncoder();
        this.beginRenderPass();
    }

    // 结束渲染帧（提交命令）
    endFrame() {
        if (this.currentPass) {
            this.currentPass.end();
        }
        
        if (this.currentEncoder) {
            const commandBuffer = this.currentEncoder.finish();
            this.device.queue.submit([commandBuffer]);
        }
        
        this.cleanup();
    }

    // 开始渲染通道
    beginRenderPass() {
        const canvasTexture = this.context.getCurrentTexture();
        const renderPassDescriptor = {
            colorAttachments: [{
                view: canvasTexture.createView(),
                loadOp: 'clear',
                storeOp: 'store',
                clearValue: { r: 0.1, g: 0.1, b: 0.1, a: 1.0 }
            }]
        };
        
        this.currentPass = this.currentEncoder.beginRenderPass(renderPassDescriptor);
        
        // 默认使用第一个可用的管线
        if (this.renderPipeline) {
            this.currentPass.setPipeline(this.renderPipeline);
            this.currentPipeline = this.renderPipeline;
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
            case RENDER_CMD_SET_VERTEX_BUFFER:
                this.executeSetVertexBufferCommand(data, offset);
                break;
            case RENDER_CMD_DRAW:
                this.executeDrawCommand(data, offset);
                break;
            case RENDER_CMD_PRESENT:
                this.executePresentCommand();
                break;
            case RENDER_CMD_SET_INDEX_BUFFER:
            case RENDER_CMD_DRAW_INDEXED:
            case RENDER_CMD_SET_UNIFORM:
                console.log(`渲染命令 ${cmdId} 已预留但未实现`);
                break;
            default:
                console.warn(`未知的渲染命令编号: ${cmdId}`);
        }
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
        
        if (this.renderPipeline) {
            this.currentPass.setPipeline(this.renderPipeline);
            this.currentPipeline = this.renderPipeline;
        }
    }

    // 执行设置顶点缓冲区命令
    executeSetVertexBufferCommand(data, offset) {
        const header = new Uint32Array(data.buffer, data.byteOffset + offset, 2);
        const [slot, bufferId] = header;
        const bufferOffset = Number(new BigUint64Array(data.buffer, data.byteOffset + offset + 12, 1)[0]);
        const bufferSize = Number(new BigUint64Array(data.buffer, data.byteOffset + offset + 20, 1)[0]);
        
        console.log(`设置顶点缓冲区命令: 槽位=${slot}, 缓冲区ID=${bufferId}, 偏移=${bufferOffset}, 大小=${bufferSize}`);
        
        if (slot === 0) {
            const vertexBuffer = this.vertexBuffers.get(bufferId);
            if (vertexBuffer) {
                this.currentPass.setVertexBuffer(slot, vertexBuffer, bufferOffset, bufferSize);
            } else {
                console.warn(`顶点缓冲区 ${bufferId} 未找到`);
            }
        } else if (slot === 1) {
            const colorBuffer = this.colorBuffers.get(bufferId);
            if (colorBuffer) {
                this.currentPass.setVertexBuffer(slot, colorBuffer, bufferOffset, bufferSize);
            } else {
                console.warn(`颜色缓冲区 ${bufferId} 未找到`);
            }
        }
    }

    // 执行绘制命令
    executeDrawCommand(data, offset) {
        const drawParams = new Uint32Array(data.buffer, data.byteOffset + offset, 4);
        const [vertexCount, instanceCount, firstVertex, firstInstance] = drawParams;
        
        console.log(`绘制命令: 顶点数=${vertexCount}, 实例数=${instanceCount}, 起始顶点=${firstVertex}, 起始实例=${firstInstance}`);
        
        this.currentPass.draw(vertexCount, instanceCount, firstVertex, firstInstance);
    }

    // 执行呈现命令
    executePresentCommand() {
        console.log('呈现命令: 准备显示渲染结果');
    }

    // 清理资源
    cleanup() {
        this.currentEncoder = null;
        this.currentPass = null;
        this.currentPipeline = null;
    }
}
