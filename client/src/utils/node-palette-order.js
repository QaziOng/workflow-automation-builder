export function normalizeNodePaletteOrder(savedOrder, availableTypes) {
  const savedTypes = Array.isArray(savedOrder) ? savedOrder : [];
  const order = [...new Set(savedTypes)].filter((type) =>
    availableTypes.includes(type),
  );

  return [
    ...order,
    ...availableTypes.filter((type) => !order.includes(type)),
  ];
}

export function moveNodePaletteItem(order, draggedType, targetType) {
  const fromIndex = order.indexOf(draggedType);
  const targetIndex = order.indexOf(targetType);
  if (fromIndex === -1 || targetIndex === -1 || fromIndex === targetIndex) {
    return order;
  }

  const nextOrder = [...order];
  nextOrder.splice(fromIndex, 1);
  nextOrder.splice(targetIndex, 0, draggedType);
  return nextOrder;
}
