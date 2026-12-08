"""
Fine-tune Qwen2.5-3B-Instruct (or 1.5B) on NXHotel Hindi + English + Hinglish dataset
using Unsloth QLoRA (100% free & open-source; runs on Google Colab Free T4 GPU or your GPU server).

Usage:
  pip install unsloth datasets trl transformers accelerate bitsandbytes
  python train_nx_hotel_agent.py
"""

from datasets import load_dataset
from unsloth import FastLanguageModel
from unsloth.chat_templates import get_chat_template, train_on_responses_only
from trl import SFTTrainer
from transformers import TrainingArguments, DataCollatorForSeq2Seq

BASE_MODEL = "unsloth/Qwen2.5-3B-Instruct-bnb-4bit"  # or "unsloth/Qwen2.5-1.5B-Instruct-bnb-4bit" for CPU servers
DATASET_PATH = "nx_hotel_dataset.jsonl"
OUTPUT_DIR = "nx_hotel_lora"
GGUF_DIR = "nx_hotel_gguf"

model, tokenizer = FastLanguageModel.from_pretrained(
    model_name=BASE_MODEL,
    max_seq_length=1024,
    dtype=None,
    load_in_4bit=True,
)

model = FastLanguageModel.get_peft_model(
    model,
    r=16,
    target_modules=["q_proj", "k_proj", "v_proj", "o_proj", "gate_proj", "up_proj", "down_proj"],
    lora_alpha=16,
    lora_dropout=0,
    bias="none",
    use_gradient_checkpointing="unsloth",
    random_state=42,
)

tokenizer = get_chat_template(tokenizer, chat_template="qwen-2.5")

def format_prompts(examples):
    convos = examples["messages"]
    texts = [tokenizer.apply_chat_template(c, tokenize=False, add_generation_prompt=False) for c in convos]
    return {"text": texts}

dataset = load_dataset("json", data_files=DATASET_PATH, split="train")
dataset = dataset.map(format_prompts, batched=True)

trainer = SFTTrainer(
    model=model,
    tokenizer=tokenizer,
    train_dataset=dataset,
    dataset_text_field="text",
    max_seq_length=1024,
    data_collator=DataCollatorForSeq2Seq(tokenizer=tokenizer),
    dataset_num_proc=2,
    packing=False,
    args=TrainingArguments(
        per_device_train_batch_size=4,
        gradient_accumulation_steps=4,
        warmup_steps=10,
        num_train_epochs=2,
        learning_rate=2e-4,
        fp16=True,
        logging_steps=25,
        optim="adamw_8bit",
        weight_decay=0.01,
        lr_scheduler_type="cosine",
        seed=42,
        output_dir=OUTPUT_DIR,
    ),
)

trainer = train_on_responses_only(
    trainer,
    instruction_part="<|im_start|>user\n",
    response_part="<|im_start|>assistant\n",
)

trainer.train()

# Export directly to quantized GGUF for Ollama deployment
model.save_pretrained_gguf(GGUF_DIR, tokenizer, quantization_method="q4_k_m")
print(f"Done! GGUF exported to {GGUF_DIR}/ — load into Ollama with: ollama create nx-hotel-agent -f Modelfile")
