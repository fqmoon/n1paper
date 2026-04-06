export class WebGPURenderer {
    constructor(canvas) {
        /**
         * @type HTMLCanvasElement
         */
        this.canvas = canvas;
        /**
         * @type GPUDevice?
         */
        this.device = null;
        /**
         * @type GPUCanvasContext?
         */
        this.context = null;
        /**
         * @type GPURenderPipeline?
         */
        this.renderPipeline = null;
        /**
         * @type GPURenderPipeline
         */
        this.quadPipeline = null;
        /**
         * @type GPUBuffer?
         */
        this.vertexBuffer = null;
        this.colorBuffer = null;
        this.uniformBuffer = null;
        this.bindGroup = null;
	    // 此处只是当前类自己追踪以反注册，与object id相关的在ResourceManager中
        this.resources = new Set(); // 跟踪所有GPU资源
    }

    async init() {
        // 检查WebGPU支持
        if (!navigator.gpu) {
            throw new Error('WebGPU not supported');
        }

        // 请求适配器
        const adapter = await navigator.gpu.requestAdapter();
        if (!adapter) {
            throw new Error('Failed to get WebGPU adapter');
        }

        // 请求设备
        this.device = await adapter.requestDevice();

        // 配置canvas上下文
        this.context = this.canvas.getContext('webgpu');
        const canvasFormat = navigator.gpu.getPreferredCanvasFormat();

        this.context.configure({
            device: this.device,
            format: canvasFormat,
        });

        // 创建渲染管线
        await this.createRenderPipeline(canvasFormat);
    }

    async createRenderPipeline(format) {
        // 着色器代码
        const shaderCode = `
            struct VertexOutput {
                @builtin(position) Position: vec4<f32>,
                @location(0) Color: vec3<f32>,
            }

            @vertex
            fn vs_main(
                @location(0) position: vec3<f32>,
                @location(1) color: vec3<f32>
            ) -> VertexOutput {
                var output: VertexOutput;
                output.Position = vec4<f32>(position, 1.0);
                output.Color = color;
                return output;
            }

            @fragment
            fn fs_main(@location(0) color: vec3<f32>) -> @location(0) vec4<f32> {
                return vec4<f32>(color, 1.0);
            }
        `;

        const shaderModule = this.device.createShaderModule({
            code: shaderCode
        });

        // 创建渲染管线
        this.renderPipeline = this.device.createRenderPipeline({
            layout: 'auto',
            vertex: {
                module: shaderModule,
                entryPoint: 'vs_main',
                buffers: [
                    {
                        arrayStride: 12, // 3 floats * 4 bytes
                        attributes: [{
                            shaderLocation: 0,
                            offset: 0,
                            format: 'float32x3'
                        }]
                    },
                    {
                        arrayStride: 12, // 3 floats * 4 bytes
                        attributes: [{
                            shaderLocation: 1,
                            offset: 0,
                            format: 'float32x3'
                        }]
                    }
                ]
            },
            fragment: {
                module: shaderModule,
                entryPoint: 'fs_main',
                targets: [{
                    format: format
                }]
            },
            primitive: {
                topology: 'triangle-list'
            }
        });
    }

    async createSdfPipeline(format) {
        // 着色器代码
        const shaderCode = `
struct VertexOutput {
    @builtin(position) Position: vec4<f32>,
    @location(0) @inerpolate(flat) Color: vec3<f32>,
    //@location(1) @inerpolate(flat) pos: vec2<f32>,
}

fn nearestK(p: vec2<f32>, a: vec2<f32>, b: vec2<f32>) -> vec2<f32>{
  let ap = p - a;
  let ab = b - a;

  let k = clmap(dot(ap, ab) / dot(ab, ab), 0.0, 1.0);
  return k;
}

@vertex
fn vs_main(
    @location(0) position: vec2<f32>,
    @location(1) color: vec3<f32>
) -> VertexOutput {
    var output: VertexOutput;
    output.Position = vec4<f32>(position, 0.0, 1.0);
    output.Color = color;
    return output;
}

@fragment
fn fs_main(@location(0) color: vec3<f32>) -> @location(0) vec4<f32> {
  f32 minDis = 9999.0f;
  for(int i = 0; i < size-1; ++i){
    var k = nearestK(uv, points[i], points[i+1]);
    var q = mix(points[i], points[i+1], k);
    minDis = min(minDis, dis);
  }
  return vec4<f32>(color, 1.0);
}
        `;

        const shaderModule = this.device.createShaderModule({
            code: shaderCode
        });

        // 创建渲染管线
        this.quadPipeline = this.device.createRenderPipeline({
            layout: 'auto',
            vertex: {
                module: shaderModule,
                entryPoint: 'vs_main',
                buffers: [
                    {
                        arrayStride: 8, // x,y
                        attributes: [{
                            shaderLocation: 0,
                            offset: 0,
                            format: 'float32x2'
                        }]
                    },
                    {
                        arrayStride: 12, // color, 3 floats * 4 bytes
                        attributes: [{
                            shaderLocation: 1,
                            offset: 0,
                            format: 'float32x3'
                        }]
                    }
                ]
            },
            fragment: {
                module: shaderModule,
                entryPoint: 'fs_main',
                targets: [{
                    format: format
                }]
            },
            primitive: {
                topology: 'quad-list'
            }
        });
    }

    // TODO 三角形用，需要删除
    createBuffers(vertices, colors) {
        // 创建顶点缓冲区
        this.vertexBuffer = this.device.createBuffer({
            size: vertices.byteLength,
            usage: GPUBufferUsage.VERTEX,
            mappedAtCreation: true,
        });

        new Float32Array(this.vertexBuffer.getMappedRange()).set(vertices);
        this.vertexBuffer.unmap();
        this.resources.add(this.vertexBuffer);

        // 创建颜色缓冲区
        this.colorBuffer = this.device.createBuffer({
            size: colors.byteLength,
            usage: GPUBufferUsage.VERTEX,
            mappedAtCreation: true,
        });

        new Float32Array(this.colorBuffer.getMappedRange()).set(colors);
        this.colorBuffer.unmap();
        this.resources.add(this.colorBuffer);
    }
    
    // 创建GPU缓冲区（供命令执行器使用）
    createBuffer(data, usage) {
        const buffer = this.device.createBuffer({
            size: data.byteLength,
            usage: usage,
            mappedAtCreation: true,
        });

        new Uint8Array(buffer.getMappedRange()).set(new Uint8Array(data));
        buffer.unmap();

        this.resources.add(buffer);
        return buffer;
    }

    // 清理所有资源
    cleanup() {
        // 销毁所有GPU资源
        this.resources.forEach(resource => {
            if (resource && typeof resource.destroy === 'function') {
                resource.destroy();
            }
        });
        this.resources.clear();

        // 清理引用
        this.vertexBuffer = null;
        this.colorBuffer = null;
        this.uniformBuffer = null;
        this.bindGroup = null;
        this.renderPipeline = null;
    }

    render() {
        if (!this.vertexBuffer || !this.colorBuffer) {
            return;
        }

        // 创建命令编码器
        const commandEncoder = this.device.createCommandEncoder();

        // 开始渲染通道
        const renderPass = commandEncoder.beginRenderPass({
            colorAttachments: [{
                view: this.context.getCurrentTexture().createView(),
                loadOp: 'clear',
                storeOp: 'store',
                clearValue: { r: 0.1, g: 0.1, b: 0.1, a: 1.0 }
            }]
        });

        // 设置渲染管线
        renderPass.setPipeline(this.renderPipeline);

        // 设置顶点缓冲区
        renderPass.setVertexBuffer(0, this.vertexBuffer);
        renderPass.setVertexBuffer(1, this.colorBuffer);

        // 绘制三角形
        renderPass.draw(3, 1, 0, 0);

        // 结束渲染通道
        renderPass.end();

        // 提交命令
        this.device.queue.submit([commandEncoder.finish()]);
    }

    resize(width, height) {
        this.canvas.width = width;
        this.canvas.height = height;

        if (this.context) {
            this.render();
        }
    }
}
