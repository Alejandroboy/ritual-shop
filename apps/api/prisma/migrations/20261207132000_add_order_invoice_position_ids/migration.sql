-- AlterTable
ALTER TABLE "Order" ADD COLUMN "invoicePositionIds" TEXT[] DEFAULT ARRAY[]::TEXT[];
