-- CreateTable
CREATE TABLE "BikeListing" (
    "id" TEXT NOT NULL DEFAULT gen_random_uuid()::text,
    "listingId" TEXT,
    "listingUrl" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "price" DECIMAL(12,2),
    "currency" TEXT NOT NULL DEFAULT 'LKR',
    "brand" TEXT,
    "model" TEXT,
    "year" INTEGER,
    "condition" TEXT,
    "mileageKm" INTEGER,
    "engineCapacity" INTEGER,
    "bikeType" TEXT,
    "fuelType" TEXT,
    "transmission" TEXT,
    "color" TEXT,
    "sellerName" TEXT,
    "sellerType" TEXT,
    "phoneNumber" TEXT,
    "province" TEXT,
    "district" TEXT,
    "city" TEXT,
    "postedAt" TIMESTAMP(3),
    "imageUrls" TEXT[],
    "imageCount" INTEGER,
    "scrapedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "rawData" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BikeListing_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "BikeListing_listingId_key" ON "BikeListing"("listingId");

-- CreateIndex
CREATE UNIQUE INDEX "BikeListing_listingUrl_key" ON "BikeListing"("listingUrl");

-- CreateIndex
CREATE INDEX "BikeListing_brand_idx" ON "BikeListing"("brand");

-- CreateIndex
CREATE INDEX "BikeListing_model_idx" ON "BikeListing"("model");

-- CreateIndex
CREATE INDEX "BikeListing_year_idx" ON "BikeListing"("year");

-- CreateIndex
CREATE INDEX "BikeListing_price_idx" ON "BikeListing"("price");

-- CreateIndex
CREATE INDEX "BikeListing_district_idx" ON "BikeListing"("district");

-- Keep updatedAt current for Supabase JS writes.
CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW."updatedAt" = CURRENT_TIMESTAMP;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "BikeListing_set_updatedAt"
BEFORE UPDATE ON "BikeListing"
FOR EACH ROW
EXECUTE FUNCTION set_updated_at();
