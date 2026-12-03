"""
agent/llm.py
------------
LLM client setup. Returns a LangChain BaseChatModel.

The rest of the agent code never imports a provider-specific class.
Everything goes through get_llm(). Swap providers here, nowhere else.

Supported LLM_PROVIDER values in .env:
  anthropic   → claude-* models via langchain-anthropic
  openai      → gpt-* models via langchain-openai
  groq        → llama/mixtral via langchain-groq
  ollama      → local models via langchain-ollama (zero cost, good for dev)

Required .env variables:
  LLM_PROVIDER   = anthropic | openai | groq | ollama
  LLM_API_KEY    = your key (not needed for ollama)
  LLM_MODEL      = model name e.g. claude-sonnet-4-6 / gpt-4o / llama3-8b-8192
"""

from functools import lru_cache
from langchain_core.language_models.chat_models import BaseChatModel
from config import get_settings

settings = get_settings()


@lru_cache(maxsize=1)
def get_llm() -> BaseChatModel:
    """
    Return a cached LangChain chat model instance.
    Called once at startup; reused for every agent run.
    lru_cache means the LLM client object is built once and reused —
    no reconnection overhead per agent invocation.
    """
    provider = settings.llm_provider.lower()

    if provider == "anthropic":
        from langchain_anthropic import ChatAnthropic
        return ChatAnthropic(
            model=settings.llm_model,
            api_key=settings.llm_api_key,
            temperature=0.2,       # low temp: we want consistent, structured decisions
            max_tokens=512,        # agent responses are short tool calls, not essays
        )

    elif provider == "openai":
        from langchain_openai import ChatOpenAI
        return ChatOpenAI(
            model=settings.llm_model,
            api_key=settings.llm_api_key,
            temperature=0.2,
            max_tokens=512,
        )

    elif provider == "groq":
        from langchain_groq import ChatGroq
        return ChatGroq(
            model=settings.llm_model,
            api_key=settings.llm_api_key,
            temperature=0.2,
            max_tokens=512,
        )

    elif provider == "ollama":
        from langchain_ollama import ChatOllama
        return ChatOllama(
            model=settings.llm_model,
            temperature=0.2,
        )

    else:
        raise ValueError(
            f"Unknown LLM_PROVIDER '{provider}'. "
            "Valid values: anthropic, openai, groq, ollama"
        )