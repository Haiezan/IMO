# 在本机验证真实图生图

这是面向主机维护人的隔离验证流程。仅限自制合成图，不能将这里的模型配置直接用于家庭正式账号。原有 [AI 运行说明](AI_OPERATIONS.md) 中的外部 AUTOMATIC1111 路径仍保留。当前增加的本地适配器在独立 Python 执行进程中运行，不开放推理端口，也不会自动回退到其他服务。

## 模型与环境

- 选择 [Stable Diffusion v1.5 固定快照](https://huggingface.co/stable-diffusion-v1-5/stable-diffusion-v1-5/tree/451f4fe16113bff5a5d2269ed5ad43b0592e9a14)。[模型卡](https://huggingface.co/stable-diffusion-v1-5/stable-diffusion-v1-5/blob/451f4fe16113bff5a5d2269ed5ad43b0592e9a14/README.md)说明研究用途、成人训练内容和偏差风险。[CreativeML OpenRAIL-M](https://huggingface.co/spaces/CompVis/stable-diffusion-license) 带有使用和再分发条件。本项目不随代码分发模型。正式产品、特定地区与儿童用户的适用性需要另行审核。
- [Diffusers 图生图管线](https://huggingface.co/docs/diffusers/using-diffusers/img2img)读取原画，等比缩放到 512 画框，保留内容边界，编码至潜空间后加噪和迭代去噪，再解码，去除临时边距。固定种子取决于画面和风格。第二版三档去噪强度为 0.32、0.60、0.74，调度器为 DPM-Solver++，总步数参数 22，实际步数随力度改变。AI 配色走另一条独立路径。
- 只把视觉识别词表中有映射的具体类别及限定风格传入模型。学生昵称、任意文本和账号信息不会拼进提示词。保留原模型 Safety Checker，先后使用家庭视觉模型检查输入和输出。重绘结果必须再通过获得授权的监护人复核。检查失败、超时或未知时不交付。本地内容判断可能漏判，禁止用一组成功样张推断儿童使用安全。
- 专用执行环境采用 Windows x64、CPython 3.14、CUDA 12.6 版 PyTorch 和独立虚拟环境。家庭主机服务使用原有 Python。开始前确认有可用的 NVIDIA 驱动、已安装的家庭视觉服务、足够磁盘和空闲显存。不要把个人照片用作测试。没有安装授权时跳过安装，不可使用真实儿童作品代替样图。

## 一次性准备

从仓库根目录打开 PowerShell。建议预留 15 GB 空间用于下载、展开和缓存。安装代码和权重只需执行一次。在已有环境直接执行校验即可。

~~~powershell
$gpu = Join-Path $env:LOCALAPPDATA 'IMO\Paintbrush\sd15-v1'
$runtime = Join-Path $gpu 'runtime'
$py = Join-Path $runtime 'Scripts\python.exe'
$model = Join-Path $gpu 'sd15'
python -m venv "$runtime"
$torch = 'https://download-r2.pytorch.org/whl/cu126/torch-2.11.0%2Bcu126-cp314-cp314-win_amd64.whl#sha256=146a8016c5abba673ea8af7d78e45e297b23e1f53c2a6749418a7c94f5d8d9ed'
& $py -m pip install --no-cache-dir "$torch" 'diffusers==0.37.1' 'transformers==4.57.6' 'accelerate==1.12.0' 'pillow==12.2.0' 'numpy==2.4.4'
python -B tools/magic_gpu_setup.py "$model" --download
~~~

[下载工具](../../tools/magic_gpu_setup.py)只下载固定快照的配置、分词器、四组 FP16 safetensors 和模型说明。每项摘要预先写入仓库。重试时复用已核对的文件，遇到不一致、部分下载或其他文件时停止并检查目录。禁止加载第三方扩展或任意检查点。

## 校验和实测

~~~powershell
$env:PYTHONUTF8 = '1'
$env:MATHATLAS_MAGIC = '1'
$env:MATHATLAS_MAGIC_SD_MODEL = 'c83908253f'
$env:MATHATLAS_MAGIC_DIFFUSERS = $model
& $py -B tools/magic_gpu_setup.py "$model" --load
$case = Join-Path $env:TEMP ('imo-gpu-' + [guid]::NewGuid())
& $py -B tools/check_magic_gpu.py --run-local --dir "$case"
~~~

执行前保证 `ollama list` 中有 `qwen3-vl:4b-instruct`，视觉服务在本机 11434。直接运行 [集成检查](../../tools/check_magic_gpu.py) 会在新临时库合成一幅房子，创建任务并检查审核前的学生读取限制，再用隔离的测试家长角色模拟批准，检查采纳后原图、可编辑层、来源关联、能量与外键。输出目录含原画、新图和指标。测试账号的批准不构成真人审核。批量验证另见[样本与复核说明](EVALUATION.md)，其中 generate 要使用上面的 `$py`，vision 与 check 使用原家庭服务 Python。三个步骤串行运行。

## 画室试用和停用

1. 按[家庭测试库说明](AI_OPERATIONS.md)初始化独立库并设置管理和审核授权。两个终端都设置上述三个 MATHATLAS 开关。用普通 Python 在回环地址启动 `lan.py`，仅执行器使用 `& $py -B magic_tasks.py --database "$db"`。同一测试库只启动一个执行器。
2. 后台「神笔马良」为测试学生启用绘画、识物、美化。只有已配置重绘模型并分配审核人时才展示重绘选项。服务启动时不自动下载权重。首次任务需校验完整模型文件，预留加载时间。
3. 打开测试画的「使用魔法」，在方法中选择「本地 AI 重绘」，核对能量后点「确认重绘」。原画不变。家长从「新图审核」查看并决定是否放行，通过后学生可以对照、下载或另存。未通过、过期或被取消的任务释放预留能量。
4. 结束试用先停执行器。清除两个终端中的 `MATHATLAS_MAGIC_DIFFUSERS` 和 `MATHATLAS_MAGIC_SD_MODEL`，重启主机和执行器即可恢复只有识物与配色的配置。需要保留只读导出与删除通道时使用 `archive`。已有生成物按原权限和联合备份流程管理。
