---
name: cerebras-inference
description: Use this to write code to call an LLM (OpenAI gpt-4.1-mini) using LiteLLM with OPENAI_API_KEY and structured outputs
---

# Calling an LLM via OpenAI

These instructions allow you to write code to call OpenAI `gpt-4.1-mini` using LiteLLM.

Note: the skill name is historical (provider switched from OpenRouter/Cerebras to OpenAI on 2026-11-25).

## Setup

The OPENAI_API_KEY must be set in the project-root .env file and loaded in as an environment variable.

The uv project must include litellm and pydantic.
`uv add litellm pydantic`

## Code snippets

### Imports and constants

```python
from litellm import completion
MODEL = "openai/gpt-4.1-mini"
```

### Code to call for a text response

```python
response = completion(model=MODEL, messages=messages)
result = response.choices[0].message.content
```

### Code to call for a Structured Outputs response

```python
response = completion(model=MODEL, messages=messages, response_format=MyBaseModelSubclass)
result = response.choices[0].message.content
result_as_object = MyBaseModelSubclass.model_validate_json(result)
```

OpenAI strict json_schema requires all fields to be required, with no defaults or Optional; nested models need no extra keys.
