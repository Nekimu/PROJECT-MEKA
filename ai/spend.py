"""Quién puede usar la nube ahora: el presupuesto global y el tope de cada cliente.

`SpendMixin` es parte de `AIService` (ai/service.py). Usa: providers, router y budget.
La identidad y su tope salen de la petición en curso (`core/caller.py`).
"""

from ai.providers import ProviderReply
from ai.routing import CapabilityError, PrivacyError
from core import caller
from core.budget import ClientBudgetExhausted
from core.logger import setup_logger

logger = setup_logger("AI_Service")


class SpendMixin:
    def _bill(self, name: str, reply: ProviderReply):
        """Anota en el presupuesto lo que factura una llamada a la nube."""
        if self.budget is None or self.providers[name].local:
            return
        try:
            billable = reply.billable_input_tokens
            entry = reply.input_tokens if billable is None else round(billable)
            self.budget.record(name, entry, reply.output_tokens)
        except Exception as e:  # El presupuesto nunca debe impedir responder
            logger.warning(f"No se pudo anotar el consumo de {name}: {e}")

    def _local_providers(self, order: list[str], need: str | None) -> list[str]:
        """Los locales que entienden `need`: primero los de la ruta, el privado y los demás."""
        names = [*order, self.router.private, *self.providers]
        return [
            n
            for n in dict.fromkeys(names)
            if n in self.providers
            and self.providers[n].local
            and (need is None or need in self.providers[n].capabilities)
        ]

    def _within_client_cap(self, order: list[str], need: str | None) -> list[str]:
        """Con tope de cliente agotado (o un proveedor sin precio, que no se podría contar) no
        hay nube para él: locales o `ClientBudgetExhausted`. Nunca se sigue en la nube."""
        who = caller.current()
        if who.cloud_cap_usd is None:
            return order
        spent_out = self.budget is None or self.budget.client_spent(who.name) >= who.cloud_cap_usd
        unpriced = []
        allowed = []
        for name in order:
            if self.providers[name].local:
                allowed.append(name)
            elif spent_out:
                continue
            elif self.budget.priced(name):
                allowed.append(name)
            else:
                unpriced.append(name)
        if unpriced:
            logger.warning(
                f"Cliente «{who.name}» con tope de nube: '{', '.join(unpriced)}' sin precio en "
                "cloud.budget.prices, así que no se le permite (el tope no podría contarlo)"
            )
        allowed = allowed or self._local_providers(order, need)
        if allowed:
            return allowed
        reason = (
            "la nube no tiene precio configurado para contar su gasto"
            if unpriced
            else "se agotó su tope de gasto en la nube"
        )
        logger.warning(f"Cliente «{who.name}»: petición rechazada, {reason}")
        raise ClientBudgetExhausted(
            f"El cliente «{who.name}» no puede usar la nube ({reason}) "
            "y ningún cerebro local puede atender esta petición"
        )

    def check_client_budget(self, task: str = "chat", private: bool = False):
        """Falla ANTES de hacer nada (agenda, memoria) si la respuesta acabaría en 429."""
        if caller.current().cloud_cap_usd is None:
            return
        try:
            order = self.router.order(task, private=private)
        except PrivacyError:
            return  # Lo resuelve la respuesta normal, que no sale del equipo
        self._within_client_cap(order, None)

    def _within_budget(self, order: list[str], need: str | None) -> list[str]:
        """Primero el tope del cliente. Luego, con el presupuesto global agotado, solo
        proveedores locales; sin ninguno local no se corta la respuesta: se sigue con la ruta
        normal y se avisa."""
        order = self._within_client_cap(order, need)
        if self.budget is None or not self.budget.exhausted():
            return order
        local = self._local_providers(order, need)
        if local:
            return local
        if need is not None:  # Que pruebe la ruta clásica (transcribir, extraer el texto...)
            raise CapabilityError(
                f"Presupuesto de nube agotado y ningún cerebro local entiende '{need}'"
            )
        logger.warning("Presupuesto de nube agotado y sin proveedor local: se sigue con la nube")
        return order
